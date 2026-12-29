import { useState, useEffect, useRef } from 'react';
import { isNative } from '@/lib/mobile';
import { openNativeLink } from '@/lib/openNativeLink';
import { validCode } from '@/lib/profileLinks';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Camera, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { z } from 'zod';
import { emptyStudyDetails, studyDetailsError } from '@/lib/studyDetails';
import { StudyDetailsForm } from '@/components/chat/StudyDetailsForm';

const signUpSchema = z.object({
  email: z.email({message:'Please enter a valid email'}),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  username: z.string().min(3, 'Username must be at least 3 characters').regex(/^[a-zA-Z0-9_]+$/, 'Username can only contain letters, numbers, and underscores'),
  fullName: z.string().min(1, 'Please enter your name').optional(),
});

const signInSchema = z.object({
  email: z.email({message:'Please enter a valid email'}),
  password: z.string().min(1, 'Please enter your password'),
});

export default function Auth() {
  const [isSignUp, setIsSignUp] = useState(false);
  const [studies, setStudies] = useState(emptyStudyDetails);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarFile,setAvatarFile]=useState<File>();
  const uploadingAvatar=loading && !!avatarFile;
  useEffect(()=>()=>{if(avatarUrl)URL.revokeObjectURL(avatarUrl);},[avatarUrl]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    username: '',
    fullName: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const { signIn, signUp, user } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    if (user) {
      const quiz=sessionStorage.getItem('pendingQuiz');
      sessionStorage.removeItem('pendingQuiz');
      if(quiz&&validCode(quiz)){navigate('/quiz#'+quiz,{replace:true});return;}
      const pending=sessionStorage.getItem('pendingProfile');
      sessionStorage.removeItem('pendingProfile');
      if(pending && validCode(pending)){navigate('/profile#'+pending,{replace:true});return;}
      const pendingInviteCode = sessionStorage.getItem('pendingInviteCode');
      if (pendingInviteCode) {
        sessionStorage.removeItem('pendingInviteCode');
        navigate('/', { state: { inviteCode: pendingInviteCode } });
      } else {
        navigate('/');
      }
    }
  }, [user, navigate]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    setErrors(prev => ({ ...prev, [name]: '' }));
  };

  const handleAvatarClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      toast({
        title: 'Invalid file',
        description: 'Please select an image file',
        variant: 'destructive',
      });
      return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      toast({
        title: 'File too large',
        description: 'Image must be less than 5MB',
        variant: 'destructive',
      });
      return;
    }

    setAvatarFile(file);
    setAvatarUrl(URL.createObjectURL(file));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});

    try {
      if (isSignUp) {
        const validated = signUpSchema.parse(formData);
        const studyError = studyDetailsError(studies);
        if (studyError) { setErrors({ studyDetails: studyError }); return; }
        setLoading(true);
        const { error } = await signUp(
          validated.email, 
          validated.password, 
          validated.username, 
          validated.fullName, studies, avatarFile
        );
        
        if (error) {
          if (error.message.includes('already registered')) {
            toast({
              title: 'Account exists',
              description: 'This email is already registered. Please sign in.',
              variant: 'destructive',
            });
          } else {
            toast({
              title: 'Sign up failed',
              description: error.message,
              variant: 'destructive',
            });
          }
        } else {
          toast({
            title: 'Welcome!',
            description: 'Your account has been created successfully.',
          });
        }
      } else {
        const validated = signInSchema.parse(formData);
        setLoading(true);
        const { error } = await signIn(validated.email, validated.password);
        
        if (error) {
          toast({
            title: 'Sign in failed',
            description: 'Invalid email or password. Please try again.',
            variant: 'destructive',
          });
        }
      }
    } catch (err) {
      if (err instanceof z.ZodError) {
        const newErrors: Record<string, string> = {};
        err.issues.forEach(e => {
          if (e.path[0]) {
            newErrors[e.path[0] as string] = e.message;
          }
        });
        setErrors(newErrors);
      }
    } finally {
      setLoading(false);
    }
  };

  const toggleMode = () => {
    setIsSignUp(!isSignUp);
    setErrors({});
    setAvatarUrl(null); setAvatarFile(undefined);
  };

  useEffect(() => {
    if (!isSignUp) return;
    const leaveSignUp = (event: Event) => {
      event.preventDefault();
      setIsSignUp(false);
      setErrors({});
      setAvatarUrl(null); setAvatarFile(undefined);
    };
    window.addEventListener('studygram-back', leaveSignUp);
    return () => window.removeEventListener('studygram-back', leaveSignUp);
  }, [isSignUp]);

  return (
    <div className="auth-viewport h-full h-[100dvh] flex items-center justify-center sg-paper p-4 overflow-auto">
      <div className="w-full max-w-[410px] my-auto rounded-3xl bg-card p-5 sm:p-8 shadow-[0_8px_50px_hsl(226_30%_20%/.09)]">
        {/* Logo */}
        <div className="text-center mb-6">
          <StudyArt scene="welcome" className="mb-2 w-[124px] sm:w-36" />
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-foreground">StudyGram</h1>
          <p className="text-muted-foreground mt-2">
            {isSignUp ? 'Create your account' : 'Sign in to your chats'}
          </p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {isSignUp && (
            <>
              {/* Avatar upload */}
              <div className="flex flex-col items-center gap-3">
                <div className="relative">
                  <div 
                    className="w-20 h-20 rounded-full bg-secondary flex items-center justify-center overflow-hidden cursor-pointer hover:opacity-80 transition-opacity"
                    onClick={handleAvatarClick}
                  >
                    {avatarUrl ? (
                      <img src={avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                    ) : (
                      <Camera className="w-8 h-8 text-muted-foreground" />
                    )}
                    {uploadingAvatar && (
                      <div className="absolute inset-0 bg-black/50 flex items-center justify-center rounded-full">
                        <Loader2 className="w-6 h-6 animate-spin text-white" />
                      </div>
                    )}
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleFileChange}
                  />
                </div>
                <p className="text-xs text-muted-foreground">Add profile picture</p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="fullName">Full Name</Label>
                <Input
                  id="fullName"
                  name="fullName"
                  placeholder="John Doe"
                  value={formData.fullName}
                  onChange={handleChange}
                  className={errors.fullName ? 'border-destructive' : ''}
                />
                {errors.fullName && (
                  <p className="text-xs text-destructive">{errors.fullName}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="username">Username</Label>
                <Input
                  id="username"
                  name="username"
                  placeholder="johndoe"
                  value={formData.username}
                  onChange={handleChange}
                  className={errors.username ? 'border-destructive' : ''}
                />
                {errors.username && (
                  <p className="text-xs text-destructive">{errors.username}</p>
                )}
              </div>

            </>
          )}

          {isSignUp && <><StudyDetailsForm value={studies} onChange={setStudies} />{errors.studyDetails && <p role="alert" className="text-xs text-destructive">{errors.studyDetails}</p>}</>}
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              placeholder="you@example.com"
              value={formData.email}
              onChange={handleChange}
              className={errors.email ? 'border-destructive' : ''}
            />
            {errors.email && (
              <p className="text-xs text-destructive">{errors.email}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <div className="relative">
              <Input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                value={formData.password}
                onChange={handleChange}
                className={errors.password ? 'border-destructive pr-10' : 'pr-10'}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword?'Hide password':'Show password'} className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.password && (
              <p className="text-xs text-destructive">{errors.password}</p>
            )}
          </div>

          {!isSignUp && <a href="/forgot-password" onClick={event=>{
            if(isNative){
              event.preventDefault();
              void openNativeLink('https://studdybuddyapp.com/forgot-password').catch(()=>window.location.assign('/forgot-password'));
            }
          }} className="block text-right text-sm font-medium text-primary py-2">Forgot password?</a>}
          {isSignUp && <div className="space-y-2 text-sm">
            <details>
              <summary className="cursor-pointer text-primary">Community rules and child safety</summary>
              <p>Do not post abuse, threats, hate, spam, sexual exploitation or impersonation. Grooming and child sexual abuse material are forbidden. Violations can lead to removal. Report concerns from the message menu or email support@studdybuddyapp.com.</p>
            </details>
            <label className="flex gap-2 items-center"><input type="checkbox" required className="size-5 shrink-0"/>I agree to StudyGram’s community rules.</label>
          </div>}
          <Button type="submit" className="h-12 w-full rounded-xl text-base" disabled={loading || uploadingAvatar}>
            {loading ? 'Please wait...' : isSignUp ? 'Create Account' : 'Sign in'}
          </Button>

          <div className="text-center">
            <button
              type="button"
              onClick={toggleMode}
              className="text-sm text-primary hover:underline"
            >
              {isSignUp ? 'Already have an account? Sign in' : "Don't have an account? Sign up"}
            </button>
          </div>
          <button type="button" className="w-full text-xs text-muted-foreground" onClick={()=>navigate('/privacy')}>Privacy, safety and account deletion</button>
        </form>
      </div>
    </div>
  );
}
import { StudyArt } from '@/components/StudyArt';
