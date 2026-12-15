import type { Metadata } from "next";
import { RelaxHub } from "@/components/app/relax-hub";

export const metadata: Metadata = { title: "Relax", robots: { index: false } };

export default function RelaxPage() {
  return <RelaxHub />;
}
