import { Card } from "@/components/ui/card";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";

export default function AppLoading() {
  return (
    <div role="status" aria-live="polite" className="mx-auto w-full max-w-[672px]">
      <span className="sr-only">Loading…</span>
      <Skeleton className="mb-3 h-4 w-24" />
      <Skeleton className="mb-6 h-10 w-3/4" />
      <Card>
        <SkeletonText lines={4} />
      </Card>
    </div>
  );
}
