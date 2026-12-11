// UI uses Turkish thousands/decimal separators; state and APIs keep ASCII decimal strings.
export function formatMoneyInput(value:string|number){
 const raw=String(value??"");
 if(raw==="")return "";
 if(!/^-?\d*(?:\.\d*)?$/.test(raw))return raw;
 const [whole,fraction]=raw.split(".");
 return whole.replace(/\B(?=(\d{3})+(?!\d))/g,".")+(fraction===undefined?"":","+fraction);
}
export function parseMoneyInput(value:string){
 const s=value.replace(/[\s\u00a0\u202f]/g,"");
 if(!/^[\d.,]*$/.test(s)||s.split(",").length>2)return null;
 const [whole,fraction]=s.split(",");
 if(fraction!==undefined&&!/^\d{0,2}$/.test(fraction))return null;
 const digits=whole.replace(/\./g,"");
 if(!digits&&fraction===undefined)return "";
 const integer=(digits||"0").replace(/^0+(?=\d)/,"");
 return integer+(fraction===undefined?"":"."+fraction);
}

export function parsePastedMoney(value:string){
 const s=value.trim().replace(/[\s\u00a0\u202f]/g,"");
 // Accept plain decimal strings and correctly grouped Turkish amounts. Never
 // treat a pasted ASCII decimal (10000.50) as an integer (1000050).
 if(/^\d+\.\d{1,2}$/.test(s))return s;
 if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(s))return null;
 return parseMoneyInput(s);
}
