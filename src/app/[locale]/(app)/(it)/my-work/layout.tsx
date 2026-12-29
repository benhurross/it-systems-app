import { WritersOnly } from "@/components/read-only";

/** Only for those who change things: one who only looks (an Executive) has nothing to do here. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <WritersOnly>{children}</WritersOnly>;
}
