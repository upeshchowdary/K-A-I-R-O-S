import { redirect } from "next/navigation";

/** Savings took this page over; old links and the assistant still come here. */
export default function Page() { redirect("/app/money/outcomes"); }
