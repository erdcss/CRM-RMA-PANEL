// A workspace tab is a stable slot. Routing updates the active slot; only an
// explicit new-tab action may increase the number of tabs.
export type WorkspaceTabState={tabs:string[];activeIndex:number};
export const MAX_WORKSPACE_TABS=40;
export function navigateWorkspaceTab(state:WorkspaceTabState,href:string):WorkspaceTabState{
 if(!state.tabs.length)return {tabs:[href],activeIndex:0};
 if(state.tabs[state.activeIndex]===href)return state;
 return {...state,tabs:state.tabs.map((tab,i)=>i===state.activeIndex?href:tab)};
}
export function addWorkspaceTab(state:WorkspaceTabState,href:string):WorkspaceTabState{
 if(state.tabs.length>=MAX_WORKSPACE_TABS)return state;
 return {tabs:[...state.tabs,href],activeIndex:state.tabs.length};
}
export function selectWorkspaceTab(state:WorkspaceTabState,index:number):WorkspaceTabState{
 if(index<0||index>=state.tabs.length||index===state.activeIndex)return state;
 return {...state,activeIndex:index};
}
export function closeWorkspaceTab(state:WorkspaceTabState,index:number,home:string):WorkspaceTabState{
 if(index<0||index>=state.tabs.length)return state;
 const tabs=state.tabs.filter((_,i)=>i!==index);
 if(!tabs.length)return {tabs:[home],activeIndex:0};
 const activeIndex=index===state.activeIndex?Math.max(0,index-1):state.activeIndex-(index<state.activeIndex?1:0);
 return {tabs,activeIndex};
}
