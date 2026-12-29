// Mirror the pre-JavaScript markup in index.html. No timer blocks a ready inbox.
export function LaunchScreen({failed=false}:{failed?:boolean}) {
  return <div className="sg-launch" role="status" aria-label="Opening StudyGram">
    <img src="/brand/studygram-192.png" width="92" height="92" alt="" />
    <strong>Study<span>Gram</span></strong>
    {failed ? <div role="alert">
      <p>{navigator.onLine===false ? 'No internet. Reconnect to finish opening StudyGram. (S01)' : 'StudyGram couldn’t finish opening. Check your connection. (S02)'}</p>
      <button type="button" onClick={()=>location.reload()}>Reload</button>
    </div> : <i aria-hidden="true"/>}
  </div>;
}
