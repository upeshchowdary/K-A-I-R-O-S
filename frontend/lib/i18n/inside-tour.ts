/** The short guide a new person sees once. `phone` says where the thing is when it stands behind the + button. */
export const tour = {
  of: "{a} of {b}", next: "Next", skip: "Skip", end: "Start",
  stops: {
    today: { name: "Today", text: "Look here each morning. It has your next job, the weather, and what your crop sells for." },
    farm: { name: "My farm", text: "All your fields in one place. Mark a field on the map once, and see how its crop is growing." },
    eye: { name: "Eye", text: "Take a photo of a sick leaf or a pesticide pack. Eye tells you what it is and what to do.", phone: "Press +, then A leaf photo." },
    call: { name: "Call", text: "Press this and just talk, in Telugu or English. KAIROS answers you aloud." },
    text: { name: "Ask", text: "Would you rather type? Write any question, such as “Will it rain this week?”", phone: "Press +, then A question." },
  } as Record<"today" | "farm" | "eye" | "call" | "text", { name: string; text: string; phone?: string }>,
};
