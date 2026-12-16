import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { 
  Dumbbell, 
  Apple, 
  RefreshCw,
  Clock,
  Flame,
  Zap,
  Droplets,
  Target,
  ChevronDown,
  ChevronUp
} from "lucide-react";
import { queryClient } from "@/lib/queryClient";
import { useState } from "react";
import fayaIcon from "@assets/generated_images/faya_ai_coach_flame_face.png";
import runningImg from "@assets/generated_images/running_workout_visual.png";
import cyclingImg from "@assets/generated_images/cycling_workout_visual.png";
import strengthImg from "@assets/generated_images/strength_workout_visual.png";
import yogaImg from "@assets/generated_images/yoga_workout_visual.png";
import hiitImg from "@assets/generated_images/hiit_workout_visual.png";
import swimmingImg from "@assets/generated_images/swimming_workout_visual.png";
import walkingImg from "@assets/generated_images/walking_workout_visual.png";
import { exerciseCatalog, type Exercise, type ExerciseKey } from "@/lib/exerciseCatalog";

/** Plays the move's looping demo clip when there is one; the illustration is the poster and fallback. */
function ExerciseMedia({ exercise }: { exercise: Exercise }) {
  const [failed, setFailed] = useState(false);
  const reducedMotion = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!exercise.video || failed || reducedMotion) {
    return <img src={exercise.image} alt={exercise.name} className="w-full h-full object-cover" />;
  }
  return (
    <video
      src={exercise.video}
      poster={exercise.image}
      autoPlay
      muted
      loop
      playsInline
      preload="metadata"
      aria-label={`${exercise.name} demonstration`}
      className="w-full h-full object-cover"
      onError={() => setFailed(true)}
      data-testid={`exercise-video-${exercise.key}`}
    />
  );
}

type WorkoutType = "running" | "cycling" | "strength" | "yoga" | "hiit" | "swimming" | "walking";

type ExerciseItem = {
  key: ExerciseKey;
  sets?: number | null;
  reps?: string | null;
  duration?: string | null;
};

type AICoachSuggestions = {
  greeting: string;
  workoutSuggestion: {
    title: string;
    description: string;
    duration: string;
    intensity: "low" | "medium" | "high";
    calorieEstimate: number;
    workoutType?: WorkoutType;
    exercises?: ExerciseItem[];
  };
  nutritionTip: {
    title: string;
    description: string;
    focus: "hydration" | "protein" | "carbs" | "recovery" | "energy";
  };
  motivation: string;
  stats: {
    weeklyCalories: number;
    weeklySteps: number;
    workoutDays: number;
    todayCalories: number;
    todaySteps: number;
  };
};

const workoutImages: Record<WorkoutType, string> = {
  running: runningImg,
  cycling: cyclingImg,
  strength: strengthImg,
  yoga: yogaImg,
  hiit: hiitImg,
  swimming: swimmingImg,
  walking: walkingImg,
};

const workoutLabels: Record<WorkoutType, string> = {
  running: "Running",
  cycling: "Cycling",
  strength: "Strength Training",
  yoga: "Yoga & Flexibility",
  hiit: "High Intensity",
  swimming: "Swimming",
  walking: "Walking",
};

const intensityColors = {
  low: "bg-green-500/10 text-green-700 border-green-500/20",
  medium: "bg-yellow-500/10 text-yellow-600 border-yellow-500/20",
  high: "bg-red-500/10 text-red-600 border-red-500/20",
};

const focusIcons = {
  hydration: Droplets,
  protein: Target,
  carbs: Zap,
  recovery: RefreshCw,
  energy: Flame,
};

export default function AICoach() {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  const { 
    data, 
    isLoading, 
    isError,
    refetch 
  } = useQuery<AICoachSuggestions>({
    queryKey: ['/api/ai-coach/suggestions'],
    staleTime: 1000 * 60 * 30, // Cache for 30 minutes
    refetchOnWindowFocus: false,
  });

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await queryClient.invalidateQueries({ queryKey: ['/api/ai-coach/suggestions'] });
    await refetch();
    setIsRefreshing(false);
  };

  if (isLoading) {
    return (
      <Card className="overflow-hidden">
        <CardHeader className="pb-3 bg-gradient-to-r from-primary/10 to-primary/5">
          <div className="flex items-center gap-2">
            <img src={fayaIcon} alt="Faya" className="h-6 w-6 rounded-full" />
            <CardTitle className="text-lg">Faya</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="p-4 space-y-4">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-20 w-full" />
        </CardContent>
      </Card>
    );
  }

  if (isError || !data) {
    return (
      <Card className="overflow-hidden">
        <CardHeader className="pb-3 bg-gradient-to-r from-primary/10 to-primary/5">
          <div className="flex items-center gap-2">
            <img src={fayaIcon} alt="Faya" className="h-6 w-6 rounded-full" />
            <CardTitle className="text-lg">Faya</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="p-4">
          <div className="text-center py-4">
            <p className="text-sm text-muted-foreground mb-3">Unable to load suggestions</p>
            <Button variant="outline" size="sm" onClick={handleRefresh} data-testid="button-retry-ai">
              <RefreshCw className="h-4 w-4 mr-2" />
              Try Again
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const FocusIcon = focusIcons[data.nutritionTip.focus] || Apple;

  return (
    <Card className="overflow-hidden" data-testid="card-ai-coach">
      <CardHeader 
        className="pb-3 bg-gradient-to-r from-primary/10 to-primary/5 cursor-pointer"
        onClick={() => setIsExpanded(!isExpanded)}
        data-testid="button-toggle-faya"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <img src={fayaIcon} alt="Faya" className="h-6 w-6 rounded-full" />
            <CardTitle className="text-lg">Faya</CardTitle>
          </div>
          <div className="flex items-center gap-1">
            <Button 
              variant="ghost" 
              size="icon" 
              onClick={(e) => { e.stopPropagation(); handleRefresh(); }}
              disabled={isRefreshing}
              className="h-8 w-8"
              data-testid="button-refresh-ai"
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            </Button>
            {isExpanded ? (
              <ChevronUp className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            )}
          </div>
        </div>
        <p className="text-sm text-muted-foreground mt-1" data-testid="text-ai-greeting">
          {data.greeting}
        </p>
        {!isExpanded && (
          <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <Dumbbell className="h-3 w-3 text-orange-500" />
              {data.workoutSuggestion.title}
            </span>
            <span className="flex items-center gap-1">
              <Clock className="h-3 w-3" />
              {data.workoutSuggestion.duration}
            </span>
            <span className="text-primary text-xs">Tap to expand</span>
          </div>
        )}
      </CardHeader>
      {isExpanded && (
        <CardContent className="p-4 space-y-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Dumbbell className="h-4 w-4 text-orange-500" />
              <span className="text-sm font-medium">Today's Workout</span>
              <span className="text-xs text-muted-foreground">(30-45 min)</span>
            </div>
            <div className="bg-muted/50 rounded-lg overflow-hidden" data-testid="card-workout-suggestion">
              {data.workoutSuggestion.workoutType && workoutImages[data.workoutSuggestion.workoutType] && (
                <div className="relative h-32 w-full">
                  <img 
                    src={workoutImages[data.workoutSuggestion.workoutType]} 
                    alt={workoutLabels[data.workoutSuggestion.workoutType] || data.workoutSuggestion.title}
                    className="w-full h-full object-cover"
                    data-testid="img-workout-type"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
                  <div className="absolute bottom-2 left-3 right-3">
                    <Badge className="bg-white/90 text-foreground hover:bg-white/80">
                      {workoutLabels[data.workoutSuggestion.workoutType]}
                    </Badge>
                  </div>
                </div>
              )}
              <div className="p-3 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="font-semibold">{data.workoutSuggestion.title}</h4>
                  <Badge 
                    variant="outline" 
                    className={intensityColors[data.workoutSuggestion.intensity]}
                  >
                    {data.workoutSuggestion.intensity}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  {data.workoutSuggestion.description}
                </p>
                
                {data.workoutSuggestion.exercises && data.workoutSuggestion.exercises.length > 0 && (
                  <div className="space-y-2" data-testid="exercise-illustrations">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                      Exercise Guide
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {data.workoutSuggestion.exercises.map((exercise, index) => {
                        const exerciseData = exerciseCatalog[exercise.key];
                        if (!exerciseData) return null;
                        
                        return (
                          <div 
                            key={`${exercise.key}-${index}`}
                            className="bg-background rounded-lg overflow-hidden border"
                            data-testid={`exercise-card-${exercise.key}`}
                          >
                            <div className="aspect-square relative">
                              <ExerciseMedia exercise={exerciseData} />
                            </div>
                            <div className="p-2 space-y-1">
                              <p className="text-xs font-semibold truncate">{exerciseData.name}</p>
                              <p className="text-[10px] text-muted-foreground line-clamp-2">
                                {exerciseData.cues}
                              </p>
                              <div className="flex items-center gap-1 text-[10px] text-primary font-medium">
                                {exercise.sets && exercise.reps && (
                                  <span>{exercise.sets} x {exercise.reps}</span>
                                )}
                                {exercise.duration && (
                                  <span>{exercise.duration}</span>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                
                <div className="flex items-center gap-4 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {data.workoutSuggestion.duration}
                  </span>
                  <span className="flex items-center gap-1">
                    <Flame className="h-3 w-3 text-orange-500" />
                    ~{data.workoutSuggestion.calorieEstimate} kcal
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Apple className="h-4 w-4 text-green-500" />
              <span className="text-sm font-medium">Nutrition Tip</span>
            </div>
            <div className="bg-muted/50 rounded-lg p-3 space-y-2" data-testid="card-nutrition-tip">
              <div className="flex items-center gap-2">
                <FocusIcon className="h-4 w-4 text-primary" />
                <h4 className="font-semibold">{data.nutritionTip.title}</h4>
              </div>
              <p className="text-sm text-muted-foreground">
                {data.nutritionTip.description}
              </p>
            </div>
          </div>

          <div className="bg-primary/5 rounded-lg p-3 border border-primary/10">
            <p className="text-sm text-center italic" data-testid="text-motivation">
              "{data.motivation}"
            </p>
          </div>
        </CardContent>
      )}
    </Card>
  );
}
