# Project rules

- Execute security-remediation SQL regression tests in isolated PGlite instances, never against real app records, so authorization tests cannot change users' data.
- Use the shared studyGramMail template in supabase/functions/_shared/studyGramMail.ts for every StudyGram-generated email. Keep the inline artwork and plain-text version together, keep codes out of subjects, previews and links, and follow docs/studygram-email.md.
