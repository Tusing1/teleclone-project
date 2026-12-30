import { studyGramMail } from '../_shared/studyGramMail.ts';

export function resetMessage(code: string) {
  if (typeof code !== 'string') throw Error('Invalid mail parameters');
  return studyGramMail({
    subject: 'Your StudyGram password reset code',
    headline: ['Reset your', 'password'],
    preview: 'Use the code in this email to reset your StudyGram password. Keep it private, even from support.',
    intro: 'Enter this code on the StudyGram reset screen to choose a new password.',
    code,
    detail: 'Use only the newest code. Never share it with anyone, even StudyGram support.',
    footer: ['Didn’t request a reset?', 'You can ignore this email. Your password hasn’t changed.'],
  });
}
