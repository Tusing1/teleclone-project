import { useState, useEffect } from 'react';
import { Loader2, Check, Sparkles } from 'lucide-react';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface InterestCategory {
    id: string;
    name: string;
    emoji: string;
}

interface InterestsOnboardingProps {
    open: boolean;
    onComplete: () => void;
    userId: string;
}

export function InterestsOnboarding({ open, onComplete, userId }: InterestsOnboardingProps) {
    const [interests, setInterests] = useState<string[]>([]);
    const [availableInterests, setAvailableInterests] = useState<InterestCategory[]>([]);
    const [saving, setSaving] = useState(false);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchInterests = async () => {
            setLoading(true);
            const { data, error } = await supabase
                .from('interest_categories')
                .select('*')
                .order('name');

            if (!error && data) {
                setAvailableInterests(data);
            }
            setLoading(false);
        };

        if (open) {
            fetchInterests();
        }
    }, [open]);

    const toggleInterest = (interest: string) => {
        setInterests(prev =>
            prev.includes(interest)
                ? prev.filter(i => i !== interest)
                : prev.length < 10
                    ? [...prev, interest]
                    : prev
        );
    };

    const handleSave = async () => {
        if (interests.length < 3) {
            toast.error('Please select at least 3 interests');
            return;
        }

        setSaving(true);
        try {
            const { error } = await supabase
                .from('profiles')
                .update({
                    interests: interests
                })
                .eq('user_id', userId);

            if (error) throw error;

            toast.success('Interests saved!');
            onComplete();
        } catch (error) {
            console.error('Error saving interests:', error);
            toast.error('Failed to save interests');
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={() => { }}>
            <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto [&>button]:hidden">
                <DialogHeader className="text-center pr-0">
                    <div className="mx-auto size-12 bg-accent rounded-full flex items-center justify-center mb-2">
                        <Sparkles className="size-6 text-primary" />
                    </div>
                    <DialogTitle className="text-xl font-semibold text-foreground">
                        What do you study?
                    </DialogTitle>
                    <DialogDescription className="text-sm text-muted-foreground">
                        Choose 3 to 10 interests to share with your connections.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                    {loading ? (
                        <div className="flex flex-col items-center justify-center py-20 gap-4">
                            <Loader2 className="h-10 w-10 animate-spin text-primary" />
                            <p className="text-muted-foreground">Loading interests…</p>
                        </div>
                    ) : availableInterests.length === 0 ? (
                        <div className="text-center py-8 px-5 bg-secondary rounded-2xl">
                            <p className="text-muted-foreground mb-4">No academic categories found.</p>
                            <p className="text-sm text-muted-foreground">Check your connection and reopen StudyGram.</p>
                        </div>
                    ) : (
                        <>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                {availableInterests.map((interest) => {
                                    const isSelected = interests.includes(interest.name);
                                    return (
                                        <button
                                            key={interest.id} aria-pressed={isSelected}
                                            onClick={() => toggleInterest(interest.name)}
                                            className={cn(
                                                "relative flex flex-col items-center justify-center gap-2 px-2 py-3 rounded-xl border transition-colors",
                                                isSelected
                                                    ? "bg-accent border-primary"
                                                    : "bg-card border-border hover:bg-secondary"
                                            )}
                                        >
                                            <span className="text-2xl">
                                                {interest.emoji}
                                            </span>
                                            <span className={cn(
                                                "text-sm font-medium leading-snug break-words max-w-full text-center",
                                                isSelected ? "text-primary" : "text-foreground"
                                            )}>
                                                {interest.name}
                                            </span>
                                            {isSelected && (
                                                <div className="absolute top-1.5 right-1.5 bg-primary rounded-full p-1">
                                                    <Check className="h-3 w-3 text-primary-foreground" />
                                                </div>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>

                            <div className="pt-3 border-t sticky -bottom-5 bg-card pb-4 z-20">
                                <div className="flex items-center justify-between mb-3 gap-2">
                                    <div className="flex flex-col">
                                        <span className="text-sm font-semibold text-foreground">
                                            Progress
                                        </span>
                                        <span className="text-xs text-muted-foreground">
                                            {interests.length}/10 selected
                                        </span>
                                    </div>
                                    {interests.length < 3 && (
                                        <Badge variant="outline" className="bg-accent text-primary border-transparent">
                                            Select {3 - interests.length} more
                                        </Badge>
                                    )}
                                </div>
                                <Button
                                    onClick={handleSave}
                                    disabled={saving || interests.length < 3}
                                    className={cn(
                                        "w-full text-base font-semibold",
                                        interests.length >= 3
                                            ? "bg-primary hover:bg-primary/90"
                                            : "bg-secondary text-muted-foreground"
                                    )}
                                >
                                    {saving ? (
                                        <>
                                            <Loader2 className="h-6 w-6 mr-3 animate-spin" />
                                            Saving…
                                        </>
                                    ) : (
                                        'Enter StudyGram'
                                    )}
                                </Button>
                            </div>
                        </>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
