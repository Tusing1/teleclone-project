import { Link2, SquarePen } from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/button';

export function EmptyState({onNew,onShare}:{onNew:()=>void;onShare:()=>void}) {
  return <div className="sg-paper grid h-full place-items-center px-6 text-center">
    <div className="flex flex-col items-center">
      <BrandMark className="mb-5 size-16 shadow-lg"/>
      <h2 className="text-2xl font-bold tracking-tight">StudyGram</h2>
      <p className="mt-1 text-sm text-muted-foreground">Choose a chat or start a conversation.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button className="rounded-full px-5" onClick={onNew}><SquarePen className="size-[18px]"/> New message</Button>
        <Button className="rounded-full bg-card px-5" variant="outline" onClick={onShare}><Link2 className="size-[18px]"/> Share profile</Button>
      </div>
    </div>
  </div>;
}
