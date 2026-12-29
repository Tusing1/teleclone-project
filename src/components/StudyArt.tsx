import { cn } from '@/lib/utils';

type Scene = 'welcome' | 'chats' | 'calls' | 'files' | 'clear' | 'search' | 'requests' | 'broadcast';

function Spark({x,y,r=1}:{x:number;y:number;r?:number}) {
  return <path transform={`translate(${x} ${y}) scale(${r})`} fill="#ffe36d" d="M0-13Q2-2 12 0 2 2 0 13-2 2-12 0-2-2 0-13Z"/>;
}

// Keep the expressions legible at small sizes. No network, animation or font is needed.
export function StudyArt({scene,className}:{scene:Scene;className?:string}) {
  const phone = scene === 'calls';
  const mint = phone || scene === 'files' || scene === 'requests' || scene === 'search';
  const happy = scene === 'welcome' || scene === 'clear' || phone;
  const lean = scene === 'search' ? 9 : phone ? -3 : -9;
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 220 148" fill="none" stroke="#282346"
    strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
    className={cn('pointer-events-none mx-auto block w-36 max-w-full shrink-0 select-none',className)}>
    <path d="M30 96C17 61 48 23 94 22c41 0 45-18 76 8 28 23 31 73-9 89-37 14-116 14-131-23Z" fill="#9982ff" stroke="none" opacity=".14"/>
    <ellipse cx="105" cy="132" rx="69" ry="7" stroke="none" fill="#7453c4" opacity=".22"/>
    <Spark x={36} y={41} r={.85}/><Spark x={192} y={87} r={.68}/>
    <circle cx="46" cy="102" r="4" fill="#ff9c91" strokeWidth="2.4"/>
    <circle cx="136" cy="17" r="3" fill="#fff" strokeWidth="2"/>
    <path d="m79 112-5 17-9-1m41-15 4 16h10" strokeWidth="4"/>
    <g transform={`rotate(${lean} 93 75)`}>
      <rect x="56" y="30" width="75" height="88" rx="9" fill={mint?'#21b495':'#7950ed'}/>
      <rect x="57" y="34" width="70" height="78" rx="6" fill="#fff9eb"/>
      <rect x="52" y="40" width="74" height="78" rx="7" fill={mint?'#83edca':'#af96ff'}/>
      <path d="M64 42v74m10-65h23" stroke={mint?'#238979':'#6743c3'}/>
      <path d="M104 51h6" stroke="#fff"/>
      {happy ? <path d="M78 80q4-8 8 0m16 0q4-8 8 0"/> : <path d="M82 77v5m24-5v5" strokeWidth="5"/>}
      <path d="M89 88q5 7 11 0"/>
      <path d="M75 87h5m29 0h5" stroke="#ff9cb3" strokeWidth="4.8"/>
      <path d={phone?'M52 96Q38 99 43 83':'M52 93Q33 83 36 70'} strokeWidth="4"/>
      <path d="M126 92q14 3 18-10" strokeWidth="4"/>
      {!phone&&<path d="m25 72-6-4m13-6-3-6m11 5 3-5" stroke="#a18aef"/>}
      {phone&&<g>
        <path d="M46 78V61C46 2 136 0 136 61V77" strokeWidth="12"/>
        <path d="M46 78V61C46 2 136 0 136 61V77" stroke="#b397ff" strokeWidth="6"/>
        <rect x="36" y="65" width="20" height="30" rx="9" fill="#9e7bf3"/>
        <rect x="123" y="65" width="20" height="30" rx="9" fill="#9e7bf3"/>
        <path d="M135 92q-1 14-23 14"/><rect x="101" y="102" width="13" height="7" rx="3.5" fill="#ffc45b"/>
      </g>}
    </g>
    {scene==='welcome'&&<g transform="rotate(12 157 55)">
      <path d="M144 98V29l13-15 12 15v69l-4 9h-16Z" fill="#ffd467"/>
      <path d="m144 29 13-15 12 15Z" fill="#ffecd0"/><path d="m153 19 4-5 4 5Z" fill="#282346"/>
      <path d="M157 36v46" stroke="#f19641"/><rect x="144" y="88" width="25" height="18" rx="5" fill="#ff9ba4"/><path d="M144 88h25"/>
    </g>}
    {scene==='search'&&<g><path d="m165 86 21 24" strokeWidth="13"/><path d="m165 86 21 24" stroke="#ffb769" strokeWidth="7"/>
      <circle cx="151" cy="69" r="26" fill="#c7edff" fillOpacity=".78" strokeWidth="5"/><path d="M138 65q1-7 10-9" stroke="white" strokeWidth="5"/></g>}
    {scene==='clear'&&<g><circle cx="156" cy="57" r="26" fill="#80eccb"/><path d="m144 57 8 8 16-18" strokeWidth="5"/></g>}
    {scene==='chats'&&<g><path d="M136 24h41q12 0 12 12v16q0 12-12 12h-21l-16 11V64q-16 0-16-12V36q0-12 12-12Z" fill="#83edca"/>
      <path d="M143 44h.1m13 0h.1m13 0h.1" strokeWidth="6"/></g>}
    {scene==='requests'&&<g transform="rotate(10 153 75)">
      <rect x="119" y="52" width="68" height="47" rx="7" fill="#fff8e6"/>
      <path d="m122 55 31 24 31-24m-61 40 21-21m39 21-21-21"/><Spark x={153} y={76} r={.8}/></g>}
    {scene==='files'&&<g transform="rotate(7 148 105)">
      <path d="M111 117V81q0-6 6-6h23l7 7h34q6 0 6 6v29Z" fill="#fcb044"/>
      <path d="M120 92V67h45l10 9v20" fill="#fffceb"/><path d="M130 78h19"/>
      <path d="M109 91h82l-5 30q-1 5-6 5h-60q-5 0-6-5Z" fill="#ffdc76"/>
      <path d="M150 98v18m-8-8 8 8 8-8"/></g>}
    {scene==='broadcast'&&<g transform="rotate(-14 155 69)">
      <path d="M131 75v17h12V78" fill="#ffbe64"/><path d="M123 58h19l27-15v47l-27-15h-19Z" fill="#83edca"/><path d="M142 58v17m37-10h10m-12-10 7-6m-7 26 7 6"/></g>}
    {phone&&<g stroke="#ae94ff" strokeWidth="5"><path d="M157 58v13m9-25v36m9-31v24m9-17v12"/></g>}
  </svg>;
}
