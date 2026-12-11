import {test} from "node:test";
import assert from "node:assert/strict";
import {navigateWorkspaceTab,addWorkspaceTab,selectWorkspaceTab,closeWorkspaceTab,MAX_WORKSPACE_TABS} from "./workspace-tab-state";
test("normal navigation and redirects replace active tab instead of adding",()=>{
 let state={tabs:["/dukkan?tab=sales"],activeIndex:0};
 for(const href of ["/dukkan?tab=sales&create=sale","/dukkan/faturalar/1?mode=view","/dukkan?tab=products","/dukkan?tab=freight"])state=navigateWorkspaceTab(state,href);
 assert.deepEqual(state,{tabs:["/dukkan?tab=freight"],activeIndex:0});
});
test("explicit plus preserves previous tab and opens a new active slot",()=>{
 const initial={tabs:["/dukkan?tab=sales"],activeIndex:0};
 let state=addWorkspaceTab(initial,"/dukkan?tab=overview");
 state=navigateWorkspaceTab(state,"/dukkan?tab=products");
 assert.deepEqual(state,{tabs:["/dukkan?tab=sales","/dukkan?tab=products"],activeIndex:1});
 state=selectWorkspaceTab(state,0);
 state=navigateWorkspaceTab(state,"/dukkan?tab=parties");
 assert.deepEqual(state,{tabs:["/dukkan?tab=parties","/dukkan?tab=products"],activeIndex:0});
});
test("closing inactive or active tabs does not append another tab",()=>{
 let state={tabs:["/a","/b","/c"],activeIndex:2};
 state=closeWorkspaceTab(state,0,"/");
 assert.deepEqual(state,{tabs:["/b","/c"],activeIndex:1});
 state=closeWorkspaceTab(state,1,"/");
 assert.deepEqual(state,{tabs:["/b"],activeIndex:0});
 assert.deepEqual(closeWorkspaceTab(state,0,"/"),{tabs:["/"],activeIndex:0});
});
test("explicit identical tabs are independently selectable and capped",()=>{
 const state=addWorkspaceTab({tabs:["/"],activeIndex:0},"/");
 assert.deepEqual(selectWorkspaceTab(state,0),{tabs:["/","/"],activeIndex:0});
 const full={tabs:Array(MAX_WORKSPACE_TABS).fill("/"),activeIndex:0};
 assert.equal(addWorkspaceTab(full,"/new"),full);
});

test("both invoice creation routes and their return routes preserve the active tab count",()=>{
 let state={tabs:["/dukkan?tab=products","/dukkan?tab=sales&storeId=1"],activeIndex:1};
 for(const href of ["/dukkan?tab=sales&storeId=1&create=sale","/dukkan?tab=sales-drafts&storeId=1","/dukkan?tab=purchases&storeId=1&create=purchase","/dukkan?tab=purchases&storeId=1"]){state=navigateWorkspaceTab(state,href);assert.equal(state.tabs.length,2);assert.equal(state.activeIndex,1);assert.equal(state.tabs[0],"/dukkan?tab=products");assert.equal(state.tabs[1],href);}
});
