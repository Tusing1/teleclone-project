const dateFormat = new Intl.DateTimeFormat(undefined,{day:'numeric',month:'long',year:'numeric'});
export function dayLabel(iso:string,previous?:string) {
  const date=new Date(iso);
  const today=new Date();
  if(previous && date.toDateString()===new Date(previous).toDateString()) return '';
  if(date.toDateString()===today.toDateString()) return 'Today';
  today.setDate(today.getDate()-1);
  if(date.toDateString()===today.toDateString()) return 'Yesterday';
  return dateFormat.format(date);
}
