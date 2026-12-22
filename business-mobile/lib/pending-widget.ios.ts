import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import Constants from "expo-constants";
import {getBusinessSession, getBusinessToken, restoreBusinessSession} from "./auth";
import {PENDING_APPLICATIONS_PATH, canShowPendingApplications, parsePendingApplicationCount, pendingWidgetTimeline} from "./pending-widget-model";

const TASK = "caliskan.business.pending-applications.refresh";
const API = (process.env.EXPO_PUBLIC_API_URL || "https://admin.ecalisgan.com").replace(/\/$/,"");
let generation = 0;
let enabled = true;
let inFlight: Promise<void> | undefined;
let previous: number | null | undefined;
let lastPublishedAt = 0;
function scheme() {
  return Constants.expoConfig?.scheme === "caliskanbusiness-dev" ? "caliskanbusiness-dev" : "caliskanbusiness";
}

async function publish(count: number | null, epoch: number) {
  if(epoch !== generation) return;
  const {default:widget} = await import("../widgets/PendingApplicationsWidget");
  if(epoch !== generation) return;
  // Refresh the expiry even when a legitimate zero is returned. Only the count,
  // never an admin credential or customer identity, enters widget shared storage.
  const timeline = pendingWidgetTimeline(count,scheme());
  widget.updateTimeline(timeline);
  // Check the persisted timeline before treating the publication as successful.
  const stored = await widget.getTimeline();
  if(epoch !== generation) return;
  if(stored.length !== timeline.length || stored[0]?.props?.count !== timeline[0].props.count ||
     stored[0]?.props?.scheme !== timeline[0].props.scheme) {
    throw new Error("Widget zaman çizelgesi kaydedilemedi");
  }
  previous = count;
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
      const response=await fetch(API+PENDING_APPLICATIONS_PATH,{
        headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal:controller.signal
      });
      if(epoch!==generation || !enabled || token!==getBusinessToken()) return;
      if(response.status===401 || response.status===403) {
        await publish(null,epoch);
        return;
      }
      if(!response.ok) throw new Error("Widget verisi alınamadı");
      const count=parsePendingApplicationCount(await response.json());
      if(epoch!==generation || !enabled || token!==getBusinessToken()) return;
      if(count===null) throw new Error("Geçersiz başvuru sayısı");
      // Keep a recent successful value if offline, not a misleading zero.
      if(previous!==count || Date.now()-lastPublishedAt>10*60*1000) await publish(count,epoch);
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
    if(!session || !canShowPendingApplications(session.user.role)){
      await publish(null,epoch);
      return BackgroundTask.BackgroundTaskResult.Success;
    }
    await refreshPendingWidget();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {return BackgroundTask.BackgroundTaskResult.Failed;}
});

export async function startPendingWidget() {
  enabled=true;
  const epoch=generation;
  // Reset the old account's timeline before reading a new session.
  if(previous === undefined) await publish(null,epoch).catch(error=>console.warn("Business widget initial state:",error));
  if(epoch!==generation || !enabled) return;
  void refreshPendingWidget().catch(error=>console.warn("Business widget refresh:",error));
  try {
    if(!await TaskManager.isTaskRegisteredAsync(TASK) && epoch===generation && enabled)
      await BackgroundTask.registerTaskAsync(TASK,{minimumInterval:15});
    if(epoch!==generation || !enabled) {
      if(await TaskManager.isTaskRegisteredAsync(TASK)) await BackgroundTask.unregisterTaskAsync(TASK);
    }
  } catch { /* Background refresh availability is system dependent. */ }
}
export async function stopPendingWidget() {
  const epoch=++generation;
  enabled=false;
  inFlight=undefined;
  previous=undefined;
  await publish(null,epoch).catch(()=>undefined);
  previous=undefined;
  try {if(await TaskManager.isTaskRegisteredAsync(TASK)) await BackgroundTask.unregisterTaskAsync(TASK);} catch {}
}
