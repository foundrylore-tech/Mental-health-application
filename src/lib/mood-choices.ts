import { Cloud, CloudRain, CloudSun, Sparkles, Sun } from "lucide-react";
import type { MoodValue } from "@/db/modules/mood-entries";

export const moodChoices: ReadonlyArray<{
  value: MoodValue;
  label: string;
  Icon: typeof CloudRain;
  level: number;
  dotClass: string;
  selectedClass: string;
}> = [
  {
    value: "really-hard",
    label: "Really hard",
    Icon: CloudRain,
    level: 1,
    dotClass: "bg-lavender",
    selectedClass: "border-lavender bg-lavender-soft text-lavender-ink",
  },
  {
    value: "low",
    label: "Low",
    Icon: Cloud,
    level: 2,
    dotClass: "bg-sky",
    selectedClass: "border-sky bg-sky-soft text-sky-ink",
  },
  {
    value: "okay",
    label: "Okay",
    Icon: CloudSun,
    level: 3,
    dotClass: "bg-apricot",
    selectedClass: "border-apricot bg-apricot-soft text-apricot-ink",
  },
  {
    value: "good",
    label: "Good",
    Icon: Sun,
    level: 4,
    dotClass: "bg-moss",
    selectedClass: "border-moss bg-moss-soft text-moss-ink",
  },
  {
    value: "great",
    label: "Great",
    Icon: Sparkles,
    level: 5,
    dotClass: "bg-primary",
    selectedClass: "border-primary bg-primary-soft text-primary-ink",
  },
];

export function getMoodChoice(value: string) {
  return moodChoices.find((m) => m.value === value);
}
