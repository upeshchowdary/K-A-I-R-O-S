import {describe,it,expect} from "vitest";
import {spokenReply,spokenSentences} from "@/lib/voice/spoken";
describe("natural reply phrasing",()=>{
 it("keeps rupees, paise, and the pricing unit",()=>expect(spokenReply("₹2,450.50 per quintal","en")).toBe("2450.50 rupees per quintal"));
 it("does not split decimals when streaming sentences",()=>expect(spokenSentences("Price: 4.75 rupees. Open Markets.","en")).toEqual(["Price: 4.75 rupees.","Open Markets."]));
 it("uses Telugu currency wording",()=>expect(spokenReply("₹2450.0","te")).toBe("2450 రూపాయలు"));
});
