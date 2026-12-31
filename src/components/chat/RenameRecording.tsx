import {useGlobalAudio} from '@/hooks/useGlobalAudio';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { recordingTitle, renamePatch } from '@/lib/recordingName';
import type { MessageWithSender } from '@/types/chat';

export function RenameRecording({ clip, close, save }: {
  clip: MessageWithSender;
  close: () => void;
  save: (name: string) => Promise<void>;
}) {
  const {renameSource} = useGlobalAudio();
  const [name, setName] = useState(recordingTitle(clip) || '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  return <Dialog open onOpenChange={open => { if (!open && !pending) close(); }}>
    <DialogContent className="max-w-sm rounded-3xl">
      <DialogTitle>Rename recording</DialogTitle>
      <DialogDescription>Only the name in Saved Messages changes.</DialogDescription>
      <form className="grid gap-4" onSubmit={async e => {
        e.preventDefault();
        if (pending) return;
        try {
          if (renamePatch(clip, name).file_name === clip.file_name) { close(); return; }
          setPending(true);
          await save(name);
          renameSource(clip.id, recordingTitle({...clip, ...renamePatch(clip, name)})!);
          close();
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Unable to rename this recording.');
          setPending(false);
        }
      }}>
        <Input aria-label="Recording name" autoFocus onFocus={e=>e.target.select()}
          maxLength={100} value={name} disabled={pending}
          onChange={e=>{setName(e.target.value); setError('');}}/>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={pending} onClick={close}>Cancel</Button>
          <Button type="submit" disabled={pending || !name.trim()}>{pending?'Saving…':'Rename'}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
