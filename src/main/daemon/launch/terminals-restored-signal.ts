let resolveRestored = (): void => {}
const restored = new Promise<void>((resolve) => {
  resolveRestored = resolve
})

/** The window has reconnected its terminals, so the app's start no longer needs the machine for itself. */
export function noteTerminalsRestored(): void {
  resolveRestored()
}

export function whenTerminalsRestored(): Promise<void> {
  return restored
}
