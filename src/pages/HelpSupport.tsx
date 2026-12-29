import { ArrowLeft, MessageCircle, Mail, BookOpen, Shield, Zap, Users, HelpCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';

export default function HelpSupport() {
  const navigate = useNavigate();

  const faqs = [
    {
      question: "How do I start a new conversation?",
      answer: "Open Connect and share your personal profile link with a classmate. Accept their request in Friend Requests, then open their chat. Your phone number stays private."
    },
    {
      question: "What do the ticks beside my messages mean?",
      answer: "In a private chat, one tick means sent. Two green ticks mean the other device confirmed your message was on screen. Offline or older apps may take longer to confirm. Clearing a chat doesn’t send a read receipt."
    },
    {
      question: "Are my messages encrypted?",
      answer: "StudyGram sets up a private messaging key when you sign in online. Older direct texts can require a backup from a previous device. Group posts, files and audio sessions have different protections."
    },
    {
      question: "How do I make audio calls?",
      answer: "Tap the phone in a chat for a regular call. To attend a live class, open the group or channel and tap Join muted. Alerts depend on notification permission and network access."
    },
    {
      question: "How do I create a channel?",
      answer: "Choose Create Channel and review the visibility before inviting your class. Admins publish posts. Comments use a linked discussion group."
    },
    {
      question: "How do I connect with someone?",
      answer: "Tap Connect or open Share my profile in the menu. Create and share your link or paste a link you received. Review new requests in Friend Requests. You can turn off or replace your link at any time!"
    },
    {
      question: "Can I use the app offline?",
      answer: "Keep recent chats offline saves up to seven days on this device. Use Save offline on a file and check Downloaded before leaving Wi-Fi. While signed in, queued texts send when you reopen StudyGram online. After an offline launch without a session, confirm them in Settings → Planner and outbox. Files need a connection. Calls need a connection."
    },
    {
      question: "How do I read a PDF without leaving a class?",
      answer: "Tap the down arrow in the audio session. Open your study PDF and use the call controls in the reader. Leaving a channel screen keeps audio connected. Leave or End stops it."
    },
    {
      question: "Where do I find scheduled classes?",
      answer: "Open your group or channel, tap the three dots and choose Upcoming calls. Times use your device’s time zone. The host starts the session manually."
    },
    {
      question: "How do I join a Google Meet class?",
      answer: "Share the complete https://meet.google.com/ meeting link in a group or channel. Tap Join Google Meet to open the meeting in Meet or a browser. Finish any StudyGram audio session first. The regular phone button always calls through StudyGram."
    },
    {
      question: "How is the lecture pilot different?",
      answer: "Regular calls stay on the usual service. When your teacher explicitly starts a pilot, open the three dots and choose Lecture pilot. It uses Cloudflare audio for up to 12 people for 15 minutes. You join as a listener and can ask questions or accept an invitation to speak."
    },
    {
      question: "How do I delete my account?",
      answer: "Open Settings and choose Request account deletion. Support will review your request."
    }
  ];

  const features = [
    {
      icon: MessageCircle,
      title: "Messaging",
      description: "Share messages, voice notes and files."
    },
    {
      icon: Users,
      title: "Groups & Channels",
      description: "Create study groups or subscribe to educational channels."
    },
    {
      icon: Zap,
      title: "AI Assistant",
      description: "Get help with your studies using our built-in AI chat feature."
    },
    {
      icon: Shield,
      title: "Privacy First",
      description: "Report messages or block direct contact from the message menu."
    }
  ];

  return (
    <div className="h-dvh overflow-y-auto bg-background border-transparent" style={{borderTopWidth:"var(--safe-area-inset-top, env(safe-area-inset-top, 0px))"}}>
      {/* Header */}
      <header className="sticky top-0 z-50 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 border-b">
        <div className="container flex items-center gap-4 h-14 max-w-4xl mx-auto px-4">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h1 className="text-lg font-semibold">Help & Support</h1>
        </div>
      </header>

      <main className="container max-w-4xl mx-auto px-4 py-6 space-y-8">
        {/* Welcome Section */}
        <section className="text-center space-y-2">
          <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto">
            <HelpCircle className="h-8 w-8 text-primary" />
          </div>
          <h2 className="text-2xl font-bold">How can we help?</h2>
          <p className="text-muted-foreground max-w-md mx-auto">
            Find answers to common questions or reach out to our support team.
          </p>
        </section>

        {/* Quick Features Overview */}
        <section className="space-y-4">
          <h3 className="text-lg font-semibold">App Features</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {features.map((feature) => (
              <Card key={feature.title} className="border-border/50">
                <CardHeader className="pb-2">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                      <feature.icon className="h-5 w-5 text-primary" />
                    </div>
                    <CardTitle className="text-base">{feature.title}</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  <CardDescription>{feature.description}</CardDescription>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* FAQ Section */}
        <section className="space-y-4">
          <h3 className="text-lg font-semibold">Frequently Asked Questions</h3>
          <Accordion type="single" collapsible className="space-y-2">
            {faqs.map((faq, index) => (
              <AccordionItem 
                key={index} 
                value={`item-${index}`}
                className="border rounded-lg px-4 bg-card"
              >
                <AccordionTrigger className="text-left hover:no-underline">
                  {faq.question}
                </AccordionTrigger>
                <AccordionContent className="text-muted-foreground">
                  {faq.answer}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>

        {/* Contact Support */}
        <section className="space-y-4">
          <h3 className="text-lg font-semibold">Still need help?</h3>
          <p className="text-sm text-muted-foreground">If the support inbox is unavailable, email <a href="mailto:nursesrevision@gmail.com" className="text-primary break-all">nursesrevision@gmail.com</a>.</p>
          <Card className="border-border/50">
            <CardContent className="pt-6">
              <div className="flex flex-col sm:flex-row gap-4">
                <Button 
                  variant="outline" 
                  className="flex-1 h-auto py-4"
                  onClick={() => window.open('mailto:support@studdybuddyapp.com', '_blank')}
                >
                  <div className="flex flex-col items-center gap-2">
                    <Mail className="h-6 w-6" />
                    <span className="font-medium">Email Support</span>
                    <span className="text-xs text-muted-foreground">support@studdybuddyapp.com</span>
                  </div>
                </Button>
                <Button 
                  variant="outline" 
                  className="flex-1 h-auto py-4"
                  onClick={() => navigate('/privacy')}
                >
                  <div className="flex flex-col items-center gap-2">
                    <BookOpen className="h-6 w-6" />
                    <span className="font-medium">Privacy and safety</span>
                    <span className="text-xs text-muted-foreground">View community rules</span>
                  </div>
                </Button>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* App Version */}
        <section className="text-center text-sm text-muted-foreground pb-8">
          <p>App Version 1.6.0</p>
          <p className="mt-1">© {new Date().getFullYear()} StudyGram. All rights reserved.</p>
        </section>
      </main>
    </div>
  );
}
