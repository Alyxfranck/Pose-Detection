import { useState } from "react"
import { ExercisePage } from "@/components/ExercisePage"
import { VideoAnalyzer } from "@/components/VideoAnalyzer"

export function App() {
  const [mode, setMode] = useState<"exercise" | "analyze">(() => {
    const params = new URLSearchParams(window.location.search)
    return params.get("mode") === "analyze" ||
      window.location.pathname === "/analyze"
      ? "analyze"
      : "exercise"
  })

  return mode === "analyze" ? (
    <VideoAnalyzer onBack={() => setMode("exercise")} />
  ) : (
    <ExercisePage onOpenAnalyzer={() => setMode("analyze")} />
  )
}

export default App
