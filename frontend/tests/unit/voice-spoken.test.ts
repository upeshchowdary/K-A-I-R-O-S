import {describe,it,expect} from "vitest";
import {spokenReply,spokenSentences,voiceReplyLocale} from "@/lib/voice/spoken";
describe("natural reply phrasing",()=>{
 it("keeps rupees, paise, and the pricing unit",()=>expect(spokenReply("₹2,450.50 per quintal","en")).toBe("2450.50 rupees per quintal"));
 it("does not split decimals when streaming sentences",()=>expect(spokenSentences("Price: 4.75 rupees. Open Markets.","en")).toEqual(["Price: 4.75 rupees.","Open Markets."]));
 it("uses Telugu currency wording",()=>expect(spokenReply("₹2450.0","te")).toBe("2450 రూపాయలు"));
});
it("keeps replies in the spoken language independently of the page setting",()=>{
  expect(voiceReplyLocale("గుంటూరు prices","auto","en","en")).toBe("te");
  expect(voiceReplyLocale("Guntur prices","te","en","en")).toBe("te");
  expect(voiceReplyLocale("Open markets","auto","en","te")).toBe("en");
});
