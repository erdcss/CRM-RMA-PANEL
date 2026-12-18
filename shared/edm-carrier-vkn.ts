// Syntax and check digit only. This does not establish ownership.
export function validCarrierVkn(v:string){
  if(!/^\d{10}$/.test(v)||/^(\d)\1{9}$/.test(v))return false;
  let sum=0;
  for(let i=0;i<9;i++){
    const digit=(Number(v[i])+9-i)%10;
    if(digit)sum+=((digit*2**(9-i))%9)||9;
  }
  return (10-sum%10)%10===Number(v[9]);
}
