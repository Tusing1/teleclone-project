import {supabase} from '@/integrations/supabase/client';
import type {Json} from '@/integrations/supabase/types';

export type Item={id:number;choices:number[]};
export type Config={items:Item[];cut:number};
export type Quiz=Config&{code:string;expires:string};
export type Result={state:'ready'|'pass'|'miss'|'self'|'accepted'|'incoming'|'pending';username?:string;questions?:number[]};
export const requestKey=(id?:string)=>['study-requests',id] as const;
export const quizKey=(id?:string)=>['study-quiz',id] as const;
export async function connect<T>(op:string,args:Json={},signal?:AbortSignal){
  const query=supabase.rpc('study_connect',{op,args});
  const {data,error}=await (signal?query.abortSignal(signal):query);
  if(error) throw error;
  return data as T;
}
export const connectError=()=>navigator.onLine?'Couldn’t update Connect. Refresh and try again.':'You’re offline. Reconnect to update Connect.';
export const bank=[
 ['What are you studying?','Nursing','Medicine','Pharmacy','Another subject'],
 ['When do you usually revise?','Evenings','Mornings','Afternoons','Weekends'],
 ['How do you like to practise?','Past questions','Flashcards','Explain a topic','Read together'],
 ['How long is a good session?','30 minutes','15 minutes','45 minutes','An hour or more'],
 ['What helps you stay in touch?','Chat messages','Voice calls','Voice notes','Shared notes'],
 ['What stage are you at?','First year','Second year','Third year','Fourth year or later'],
 ['What is your next goal?','Exam prep','Clinical skills','Coursework','A weekly routine'],
 ['How often should we meet?','Twice a week','Once a week','Most days','Only before exams']
]
;
export const defaults:Config={items:[0,1,2,3,4].map(id=>({id,choices:id===2?[0,1]:[0]})),cut:4};
export const quizBase='https://studdybuddyapp.com/quiz#';
