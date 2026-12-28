import { randomInt } from "node:crypto";

// No 0/O, 1/l/I: the password is often read out or typed on a phone.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";

/** 15 random characters in groups of five, about 86 bits. */
export function generateSupplierPassword(): string {
  const part = () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return [part(), part(), part()].join("-");
}
