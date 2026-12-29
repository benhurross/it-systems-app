import { AreaGuard } from "@/components/app-shell/area-guard";
import { ReadOnlyArea } from "@/components/read-only";

export default function ItLayout({ children }: LayoutProps<"/[locale]">) {
  return (
    <AreaGuard area="it">
      <ReadOnlyArea>{children}</ReadOnlyArea>
    </AreaGuard>
  );
}
