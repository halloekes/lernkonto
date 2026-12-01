// Kleines Konfetti beim Abschluss. Rein dekorativ, nur CSS; bei „weniger Bewegung“ abgeschaltet (styles.css).
const COLORS = ["#e2574c", "#fff36b", "#1f4fbf", "#1d7a3a", "#f5a623", "#9b59b6"];

export function Confetti() {
  const pieces = Array.from({ length: 36 }, (_, i) => ({
    left: (i * 37) % 100,
    delay: (i % 9) * 0.08,
    duration: 1.6 + ((i * 13) % 10) / 10,
    color: COLORS[i % COLORS.length],
    rotate: (i * 47) % 360,
  }));
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((p, i) => (
        <span key={i} style={{
          left: `${p.left}%`, background: p.color, animationDelay: `${p.delay}s`,
          animationDuration: `${p.duration}s`, transform: `rotate(${p.rotate}deg)`,
        }} />
      ))}
    </div>
  );
}
