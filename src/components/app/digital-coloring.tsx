"use client";

import { Download, RotateCcw, Undo2 } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import {
  applyColorFill,
  COLORING_PALETTE,
  COLORING_TEMPLATES,
  createColoringState,
  resetColoring,
  serializeColoringSvg,
  undoColorFill,
  type ColoringState,
} from "@/lib/play/games";

export function DigitalColoring() {
  const { toast } = useToast();
  const [state, setState] = useState<ColoringState>(() => createColoringState(COLORING_TEMPLATES[0].id));
  const [activeHex, setActiveHex] = useState<string>(COLORING_PALETTE[0].hex);

  const template =
    COLORING_TEMPLATES.find((t) => t.id === state.templateId) ?? COLORING_TEMPLATES[0];
  const activeSwatch =
    COLORING_PALETTE.find((s) => s.hex === activeHex) ?? COLORING_PALETTE[0];

  function handleRegionFill(regionId: string) {
    setState((prev) => applyColorFill(prev, regionId, activeHex));
  }

  function handleRegionKeyDown(e: KeyboardEvent<SVGPathElement>, regionId: string) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleRegionFill(regionId);
    }
  }

  function handleDownloadSvg() {
    try {
      const svgMarkup = serializeColoringSvg(template, state.fills);
      const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `kalma-${template.id}.svg`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast({ tone: "success", title: "Artwork downloaded to your device" });
    } catch {
      toast({ tone: "error", title: "Could not download artwork in this browser" });
    }
  }

  return (
    <Card as="section" aria-labelledby="digital-coloring-heading">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div>
          <CardTitle as="h2" id="digital-coloring-heading">
            Warm Lantern Coloring
          </CardTitle>
          <CardDescription className="mt-1">
            Pick a soft color below and tap any shape to fill it in. Your artwork stays on your device and is never uploaded.
          </CardDescription>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Choose a coloring template">
          {COLORING_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              aria-pressed={tpl.id === template.id}
              onClick={() => setState(createColoringState(tpl.id))}
              className={cn(
                "inline-flex min-h-11 items-center rounded-control border px-3 text-xs font-medium whitespace-nowrap transition-colors",
                tpl.id === template.id
                  ? "border-apricot/45 bg-apricot-soft text-apricot-ink"
                  : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
              )}
            >
              {tpl.title}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-faint">
          Palette · Active: {activeSwatch.label}
        </p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Coloring palette">
          {COLORING_PALETTE.map((swatch) => {
            const selected = swatch.hex === activeHex;
            return (
              <button
                key={swatch.id}
                type="button"
                aria-pressed={selected}
                aria-label={`${swatch.label}${selected ? " (selected)" : ""}`}
                onClick={() => setActiveHex(swatch.hex)}
                className={cn(
                  "inline-flex min-h-11 items-center gap-2 rounded-control border px-3 text-xs font-medium whitespace-nowrap transition-colors",
                  selected
                    ? "border-ink bg-sunken text-ink ring-2 ring-primary/35"
                    : "border-line bg-surface text-ink-soft hover:bg-sunken",
                )}
              >
                <span
                  aria-hidden="true"
                  className="size-5 shrink-0 rounded-full border border-ink/20"
                  style={{ backgroundColor: swatch.hex }}
                />
                <span>{swatch.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 rounded-card border border-line bg-sunken p-4">
        <p className="mb-2 text-xs text-ink-faint">{template.description}</p>
        <svg
          viewBox={template.viewBox}
          className="mx-auto w-full max-w-[460px] rounded-card border border-line bg-[#faf7f2] shadow-xs"
          role="group"
          aria-label={`${template.title} interactive coloring canvas`}
        >
          {template.regions.map((region) => {
            const fill = state.fills[region.id] ?? "#faf7f2";
            return (
              <path
                key={region.id}
                d={region.pathD}
                fill={fill}
                stroke="#3e3932"
                strokeWidth="2"
                strokeLinejoin="round"
                role="button"
                tabIndex={0}
                aria-label={`${region.label} — tap to fill with ${activeSwatch.label}`}
                onClick={() => handleRegionFill(region.id)}
                onKeyDown={(e) => handleRegionKeyDown(e, region.id)}
                className="cursor-pointer transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary focus-visible:stroke-[#23544e] focus-visible:stroke-[3.5]"
              />
            );
          })}
        </svg>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={state.history.length === 0}
            onClick={() => setState((prev) => undoColorFill(prev))}
          >
            <Undo2 className="size-4" aria-hidden="true" />
            Undo
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={Object.keys(state.fills).length === 0}
            onClick={() => setState((prev) => resetColoring(prev))}
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            Reset artwork
          </Button>
        </div>

        <Button size="sm" variant="secondary" onClick={handleDownloadSvg}>
          <Download className="size-4" aria-hidden="true" />
          Download SVG locally
        </Button>
      </div>
    </Card>
  );
}
