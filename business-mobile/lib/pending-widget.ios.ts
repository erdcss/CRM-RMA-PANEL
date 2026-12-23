import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import {deleteBackgroundItem, readBackgroundItem, writeBackgroundItem} from "./background-secure-store";
import {getBusinessSession, getBusinessToken, isBusinessSessionUnreadable, restoreBusinessSession} from "./auth";
import {PENDING_APPLICATIONS_PATH, canKeepWidgetTimeline, canShowPendingApplications, parsePendingApplicationCount, parseSalesToday, pendingWidgetTimeline} from "./pending-widget-model";

const PUSH_TASK = "caliskan.business.pending-applications.push";
const ACCESS_KEY = "caliskan.business.widget.access.v1";
const TASK = "caliskan.business.pending-applications.refresh";
// Renewing also replaces a credential the server no longer accepts.
const RENEW_AFTER = 60*60*1000;
const API = (process.env.EXPO_PUBLIC_API_URL || "https://admin.ecalisgan.com").replace(/\/$/,"");
let generation = 0;
let enabled = true;
let inFlight: Promise<void> | undefined;
let previous: number | null | undefined;
let previousSales: number | null = null;
let lastPublishedAt = 0;
let access: {userId:number; credential:string; renewedAt:number} | null = null;
function scheme() {
  return Constants.expoConfig?.scheme === "caliskanbusiness-dev" ? "caliskanbusiness-dev" : "caliskanbusiness";
}

async function loadAccess(userId:number) {
  if(access?.userId===userId)return access;
  const stored=await readBackgroundItem(ACCESS_KEY);
  try {
    const candidate=JSON.parse(stored||"null");
    if(candidate?.userId===userId && /^[a-f0-9]{64}$/.test(candidate.credential))return candidate as NonNullable<typeof access>;
  } catch {}
  return null;
}

async function publish(count: number | null, epoch: number, credential?:string, sales:number|null=null) {
  if(epoch !== generation) return;
  const {default:widget} = await import("../widgets/PendingApplicationsWidget");
  if(epoch !== generation) return;
  // Only the two totals and a separate read-only widget credential enter App Group storage.
  const timeline = pendingWidgetTimeline(count,scheme(),Date.now(),credential,sales);
  widget.updateTimeline(timeline);
  // Check the persisted timeline before treating the publication as successful.
  const stored = await widget.getTimeline();
  if(epoch !== generation) return;
  if(stored.length !== timeline.length || stored[0]?.props?.count !== timeline[0].props.count ||
     stored[0]?.props?.sales !== timeline[0].props.sales ||
     stored[0]?.props?.scheme !== timeline[0].props.scheme || stored[0]?.props?.credential !== timeline[0].props.credential) {
    throw new Error("Widget zaman çizelgesi kaydedilemedi");
  }
  previous = count;
  previousSales = sales;
  lastPublishedAt = Date.now();
}

export async function refreshPendingWidget(): Promise<void> {
  if(!enabled) return;
  if(inFlight) return inFlight;
  const epoch = generation;
  const session = await getBusinessSession();
  if(epoch!==generation || !enabled || !session || !canShowPendingApplications(session.user.role)) return;
  if(inFlight) return inFlight;
  const task = (async()=>{
    const token=session.token;
    const controller=new AbortController();
    const deadline=setTimeout(()=>controller.abort(),10000);
    try {
      if(!access){
        const own = await loadAccess(session.user.id).catch(()=>null);
        if(epoch!==generation || !enabled)return;
        access=own;
      }
      const renew=!access || access.userId!==session.user.id || Date.now()-access.renewedAt>RENEW_AFTER;
      const response=await fetch(API+(renew?"/api/business-widget/live/access":PENDING_APPLICATIONS_PATH),{
        ...(renew?{method:"POST",body:JSON.stringify({credential:access?.userId===session.user.id?access?.credential:undefined})}:{}),
        headers:{Authorization:"Bearer "+token,Accept:"application/json","Content-Type":"application/json"},signal:controller.signal
      });
      if(epoch!==generation || !enabled || token!==getBusinessToken()) return;
      if(response.status===401 || response.status===403) {
        access=null;
        await deleteBackgroundItem(ACCESS_KEY).catch(()=>undefined);
        await publish(null,epoch);
        return;
      }
      if(!response.ok) throw new Error("Widget verisi alınamadı");
      const payload=await response.json();
      const count=parsePendingApplicationCount(payload);
      const sales=parseSalesToday(payload);
      if(epoch!==generation || !enabled || token!==getBusinessToken()) return;
      if(count===null) throw new Error("Geçersiz başvuru sayısı");
      if(renew){
        if(typeof payload.credential!=="string" || !/^[a-f0-9]{64}$/.test(payload.credential))throw new Error("Widget erişimi alınamadı");
        access={userId:session.user.id,credential:payload.credential,renewedAt:Date.now()};
        await writeBackgroundItem(ACCESS_KEY,JSON.stringify(access)).catch(()=>undefined);
      }
      if(epoch!==generation || !enabled || token!==getBusinessToken())return;
      // Keep a recent successful value if offline, not a misleading zero.
      if(renew || previous!==count || previousSales!==sales || Date.now()-lastPublishedAt>10*60*1000) await publish(count,epoch,access?.credential,sales);
    } finally {clearTimeout(deadline);}
  })();
  inFlight=task;
  try {await task;} finally {if(inFlight===task)inFlight=undefined;}
}

TaskManager.defineTask(TASK,async()=>{
  try {
    const epoch=generation;
    const session=await restoreBusinessSession();
    if(epoch!==generation || !enabled) return BackgroundTask.BackgroundTaskResult.Success;
    // The keychain is unreadable before the first unlock; the widget keeps its data.
    if(!session && isBusinessSessionUnreadable()) return BackgroundTask.BackgroundTaskResult.Success;
    if(!session || !canShowPendingApplications(session.user.role)){
      await publish(null,epoch);
      return BackgroundTask.BackgroundTaskResult.Success;
    }
    await refreshPendingWidget();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {return BackgroundTask.BackgroundTaskResult.Failed;}
});

TaskManager.defineTask(PUSH_TASK,async({data,error})=>{
  if(error||!data)return;
  // Only the designated headless message (or an existing application notification) refreshes.
  const raw=data as {data?:{body?:unknown;type?:unknown};notification?:{request?:{content?:{data?:Record<string,unknown>}}}};
  let body:unknown=raw.data?.body;
  if(typeof body==="string"){try{body=JSON.parse(body);}catch{body=null;}}
  const type=(body as {type?:unknown}|null)?.type || raw.data?.type || raw.notification?.request?.content?.data?.type;
  if(type!=="pending_applications_changed" && type!=="b2b_application")return;
  const session=await restoreBusinessSession();
  if(session && canShowPendingApplications(session.user.role))await refreshPendingWidget().catch(()=>undefined);
});

async function ownsStoredTimeline() {
  try {
    const session=await getBusinessSession();
    if(!session)return false;
    const own=await loadAccess(session.user.id);
    const {default:widget}=await import("../widgets/PendingApplicationsWidget");
    return canKeepWidgetTimeline((await widget.getTimeline())[0]?.props?.credential,own?.credential);
  } catch {return false;}
}

export async function startPendingWidget() {
  enabled=true;
  const epoch=generation;
  // Clear another account's timeline, but keep this account's last totals and
  // credential so an offline start does not blank the widget.
  if(previous === undefined && !await ownsStoredTimeline())
    await publish(null,epoch).catch(error=>console.warn("Business widget initial state:",error));
  if(epoch!==generation || !enabled) return;
  void refreshPendingWidget().catch(error=>console.warn("Business widget refresh:",error));
  try {
    if(!await TaskManager.isTaskRegisteredAsync(PUSH_TASK) && epoch===generation && enabled)await Notifications.registerTaskAsync(PUSH_TASK);
    if(!await TaskManager.isTaskRegisteredAsync(TASK) && epoch===generation && enabled)
      await BackgroundTask.registerTaskAsync(TASK,{minimumInterval:15});
    if(epoch!==generation || !enabled) {
      if(await TaskManager.isTaskRegisteredAsync(TASK)) await BackgroundTask.unregisterTaskAsync(TASK);
      if(await TaskManager.isTaskRegisteredAsync(PUSH_TASK)) await Notifications.unregisterTaskAsync(PUSH_TASK);
    }
  } catch { /* Background refresh availability is system dependent. */ }
}
export async function stopPendingWidget() {
  const epoch=++generation;
  enabled=false;
  inFlight=undefined;
  previous=undefined;
  const saved=access?.credential;
  access=null;
  await publish(null,epoch).catch(()=>undefined);
  const stored=await readBackgroundItem(ACCESS_KEY).catch(()=>null);
  await deleteBackgroundItem(ACCESS_KEY).catch(()=>undefined);
  let credential=saved;
  try {credential=credential||JSON.parse(stored||"null")?.credential;}catch{}
  if(credential)void fetch(API+"/api/business-widget/live/access",{method:"DELETE",headers:{Authorization:"Bearer "+credential}}).catch(()=>undefined);
  previous=undefined;
  try {if(await TaskManager.isTaskRegisteredAsync(TASK)) await BackgroundTask.unregisterTaskAsync(TASK);} catch {}
  try {if(await TaskManager.isTaskRegisteredAsync(PUSH_TASK)) await Notifications.unregisterTaskAsync(PUSH_TASK);} catch {}
}
