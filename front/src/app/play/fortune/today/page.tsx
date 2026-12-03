import { redirect } from "next/navigation";
export const dynamic = "force-dynamic";
export default function Today() {
  redirect(
    "/play/fortune/" +
      new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(
        new Date(),
      ),
  );
}
