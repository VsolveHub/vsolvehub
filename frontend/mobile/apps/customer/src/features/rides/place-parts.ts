// A place as the rider reads it (docs/rides-v3/DECISIONS.md V27): its name in bold, then the rest
// of the address on one grey line. The server sends one address; its first part, up to the first
// comma, is usually the building or place the rider picked ("Kapil Towers"), the rest is where it is.
// Two kinds of first part are not a name: a Plus Code from the map's pin ("C8M6+69F"), which is
// left out, and a bare door or plot number ("451"), which keeps the road after it ("451, Road No. 40").

export interface PlaceParts {
  /** The building, shop, landmark or street the address starts with. */
  name: string;
  /** The rest of the address, or "" when there is nothing after the name. */
  rest: string;
}

/** A Plus Code as maps write it: "C8M6+69F", or a short one like "M6+69". */
const PLUS_CODE = /^[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{0,3}$/i;
/** A door or plot number on its own: digits, maybe a letter, slash or dash ("451", "12-3/A"). */
const DOOR_NUMBER = /^(?=.*\d)[\dA-Za-z/-]{1,7}$/;

/** The address without a Plus Code at its start: the same text the rider should read anywhere. */
export function withoutPlusCode(address: string): string {
  const parts = address.split(",");
  if (parts.length > 1 && PLUS_CODE.test(parts[0].trim())) return parts.slice(1).join(",").trim();
  return address.trim();
}

export function placeParts(address: string): PlaceParts {
  const parts = withoutPlusCode(address)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return { name: address.trim(), rest: "" };
  let take = 1;
  if (parts.length > 2 && DOOR_NUMBER.test(parts[0])) take = 2;
  return { name: parts.slice(0, take).join(", "), rest: parts.slice(take).join(", ") };
}
