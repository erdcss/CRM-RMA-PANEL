import {test} from "node:test";
import assert from "node:assert/strict";
import {formatMoneyInput,parseMoneyInput,parsePastedMoney} from "./dukkan-money-input";
test("Turkish grouping does not change canonical money values",()=>{
 for(const [raw,display] of [["10000","10.000"],["1234567.89","1.234.567,89"],["0.05","0,05"],["1000.","1.000,"],["",""],["1234.00","1.234,00"]]){
  assert.equal(formatMoneyInput(raw),display);
  assert.equal(parseMoneyInput(display),raw);
 }
});
test("formatted paste, decimal typing and invalid input",()=>{
 assert.equal(parseMoneyInput("1.234.567,89"),"1234567.89");
 assert.equal(parseMoneyInput(",50"),"0.50");
 assert.equal(parseMoneyInput("1 000,5"),"1000.5");
 assert.equal(parseMoneyInput("1,234"),null);
 assert.equal(parseMoneyInput("1,2,3"),null);
 assert.equal(parseMoneyInput("abc"),null);
});

test("pasted decimal values never become hundredfold amounts",()=>{
 assert.equal(parsePastedMoney("10000.50"),"10000.50");
 assert.equal(parsePastedMoney("10.000,50"),"10000.50");
 assert.equal(parsePastedMoney("10.000"),"10000");
 assert.equal(parsePastedMoney("1.234.56"),null);
});
