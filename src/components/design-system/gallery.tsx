"use client";

import { Heart, MoreHorizontal, Settings } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { BottomSheet, BottomSheetClose, BottomSheetContent, BottomSheetTrigger } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { ContentWarning } from "@/components/ui/content-warning";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="border-t border-line pt-8">
      <h3 id={id} className="mb-4 text-h3 font-semibold">
        {title}
      </h3>
      <div className="flex flex-wrap items-start gap-3">{children}</div>
    </section>
  );
}

export function ComponentGallery() {
  const { toast } = useToast();
  const [topics, setTopics] = useState<string[]>(["Sleep"]);
  const [value, setValue] = useState("");
  const [loading, setLoading] = useState(false);

  const toggle = (topic: string) =>
    setTopics((current) => (current.includes(topic) ? current.filter((t) => t !== topic) : [...current, topic]));

  return (
    <div className="grid gap-8">
      <Block id="ds-buttons" title="Button & IconButton">
        <Button>Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="soft">Soft</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="urgent">Urgent (reserved)</Button>
        <Button disabled>Disabled</Button>
        <Button
          loading={loading}
          onClick={() => {
            setLoading(true);
            window.setTimeout(() => setLoading(false), 1800);
          }}
        >
          {loading ? "Saving…" : "Click for loading"}
        </Button>
        <Button size="sm">Small</Button>
        <Button size="lg">Large</Button>
        <IconButton label="Favorite" variant="soft">
          <Heart aria-hidden="true" />
        </IconButton>
        <IconButton label="Settings" variant="outline">
          <Settings aria-hidden="true" />
        </IconButton>
      </Block>

      <Block id="ds-forms" title="Input & Textarea">
        <div className="grid w-full max-w-md gap-4">
          <Input label="Display name" hint="This is the name others will see." placeholder="e.g. Quiet Willow" value={value} onChange={(e) => setValue(e.target.value)} />
          <Input label="With an error" defaultValue="ab" error="Please use at least 3 characters." />
          <Textarea label="What's on your mind?" placeholder="Take your time…" />
        </div>
      </Block>

      <Block id="ds-chips" title="Chip (toggle), Badge, Avatar">
        {["Sleep", "Work", "Family", "Loneliness"].map((topic) => (
          <Chip key={topic} selected={topics.includes(topic)} onClick={() => toggle(topic)}>
            {topic}
          </Chip>
        ))}
        <div className="flex basis-full flex-wrap items-center gap-2">
          <Badge>Neutral</Badge>
          <Badge tone="primary">Primary</Badge>
          <Badge tone="lavender">Lavender</Badge>
          <Badge tone="apricot">Apricot</Badge>
          <Badge tone="sky">Sky</Badge>
          <Badge tone="moss">Moss</Badge>
          <Badge tone="success">Success</Badge>
          <Badge tone="warning">Warning</Badge>
          <Badge tone="error">Error</Badge>
          <Badge tone="urgent">Urgent</Badge>
        </div>
        <div className="flex basis-full items-center gap-3">
          <Avatar name="Quiet Willow" size="sm" tone="lavender" />
          <Avatar name="Gentle Fern" tone="moss" />
          <Avatar name="Soft Harbor" size="lg" tone="sky" />
          <Avatar name="Warm Ember" size="lg" tone="apricot" />
        </div>
      </Block>

      <Block id="ds-cards" title="Card">
        <Card className="w-full max-w-xs">
          <CardTitle>Default card</CardTitle>
          <CardDescription className="mt-1">Soft border and a warm, subtle shadow.</CardDescription>
        </Card>
        <Card variant="tinted" tone="lavender" className="w-full max-w-xs">
          <CardTitle className="text-lavender-ink">Tinted card</CardTitle>
          <CardDescription className="mt-1 text-lavender-ink/90">Module accent surface.</CardDescription>
        </Card>
        <Card variant="sunken" className="w-full max-w-xs">
          <CardTitle>Sunken card</CardTitle>
          <CardDescription className="mt-1">For quieter supporting content.</CardDescription>
        </Card>
      </Block>

      <Block id="ds-tabs" title="Tabs">
        <Tabs defaultValue="one" className="w-full max-w-md">
          <TabsList aria-label="Example tabs">
            <TabsTrigger value="one">First</TabsTrigger>
            <TabsTrigger value="two">Second</TabsTrigger>
            <TabsTrigger value="three">Third</TabsTrigger>
          </TabsList>
          <TabsContent value="one">Arrow keys move between tabs.</TabsContent>
          <TabsContent value="two">Only the active panel is shown.</TabsContent>
          <TabsContent value="three">Focus is always visible.</TabsContent>
        </Tabs>
      </Block>

      <Block id="ds-overlays" title="DropdownMenu, Dialog, BottomSheet, Toast">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton label="More options" variant="outline">
              <MoreHorizontal aria-hidden="true" />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>Actions</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => toast({ title: "Copied (demo)", tone: "success" })}>Copy link</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => toast({ title: "Reported (demo)", description: "Nothing was sent.", tone: "info" })}>
              Report
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Dialog>
          <DialogTrigger asChild>
            <Button variant="secondary">Open dialog</Button>
          </DialogTrigger>
          <DialogContent title="Leave this conversation?" description="You can rejoin whenever you like.">
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button variant="ghost">Stay</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button>Leave</Button>
              </DialogClose>
            </div>
          </DialogContent>
        </Dialog>

        <BottomSheet>
          <BottomSheetTrigger asChild>
            <Button variant="secondary">Open bottom sheet</Button>
          </BottomSheetTrigger>
          <BottomSheetContent title="A bottom sheet" description="Anchored to the bottom on phones; centered on larger screens.">
            <BottomSheetClose asChild>
              <Button fullWidth>Done</Button>
            </BottomSheetClose>
          </BottomSheetContent>
        </BottomSheet>

        <Button variant="soft" onClick={() => toast({ title: "Saved", description: "A calm confirmation.", tone: "success" })}>
          Success toast
        </Button>
        <Button variant="soft" onClick={() => toast({ title: "Couldn't save", description: "Please try again.", tone: "error" })}>
          Error toast
        </Button>
      </Block>

      <Block id="ds-alerts" title="Alert">
        <div className="grid w-full max-w-2xl gap-3">
          <Alert tone="info" title="Information">Something helpful to know.</Alert>
          <Alert tone="success" title="Success">That worked.</Alert>
          <Alert tone="warning" title="Warning">Worth a second look.</Alert>
          <Alert tone="error" title="Error">Something needs fixing.</Alert>
          <Alert tone="urgent" title="Urgent help">Reserved for urgent-help messaging only.</Alert>
        </div>
      </Block>

      <Block id="ds-states" title="Skeleton, EmptyState, ContentWarning">
        <Card className="w-full max-w-xs" aria-busy="true">
          <Skeleton className="mb-4 h-5 w-1/2" />
          <SkeletonText lines={3} />
        </Card>
        <div className="w-full max-w-md">
          <EmptyState icon={<Heart />} title="Nothing here yet" description="When there's something to show, it will appear here." headingLevel="h3" />
        </div>
        <div className="w-full max-w-md">
          <ContentWarning label="Mentions of difficult feelings">
            <p>Example of hidden content that is only rendered after you choose to show it.</p>
          </ContentWarning>
        </div>
      </Block>
    </div>
  );
}
