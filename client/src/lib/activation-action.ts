// The checklist lives above the router. Share a deliberate selection with it
// before navigation so it doesn't open over the chosen form. Never infer a save.
export type ActivationAction = 'connect_health' | 'log_activity' | 'join_team';
type Listener = (action: ActivationAction) => void;
const listeners = new Set<Listener>();
export function onActivationChoice(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function chooseActivation(action: ActivationAction) {
  listeners.forEach(listener => listener(action));
}
