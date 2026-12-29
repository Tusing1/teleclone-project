export const deviceSource = (url:string) => /^(?:blob|data|capacitor|file):/i.test(url);
export function playbackFeedback(local:boolean, online:boolean, code?:number) {
  if (local) return 'This device can’t play the local audio. Your file was kept. (A04)';
  if (!online) return 'No internet. This audio needs Wi-Fi or mobile data because it isn’t available offline. (A01)';
  if (code===3) return 'This device couldn’t decode the audio. Ask for a different format. (A03)';
  if (code===4) return 'The audio link or format isn’t available. Reopen the message to refresh it. (A05)';
  return 'Audio can’t be reached. Check your internet connection and access to this chat. (A02)';
}
export function offlineSaveFeedback(error:unknown) {
  if (navigator.onLine===false) return 'No internet. Connect to Wi-Fi or mobile data to download this file. (D01)';
  if (error instanceof Error && /quota|space|storage/i.test(error.name+' '+error.message))
    return 'Check the free storage on your device before saving. (D02)';
  return 'Download incomplete. Check your internet connection and access to the file. (D03)';
}
