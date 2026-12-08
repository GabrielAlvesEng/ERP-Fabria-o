import { useEffect, useRef, useState } from 'react';
import { Eraser } from 'lucide-react';

// Assinatura com o dedo (ou mouse) na tela. Devolve um PNG pequeno (data URL) para guardar no apontamento.
export function Assinatura({ onChange }: { onChange: (png: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const desenhando = useRef(false);
  const ultimo = useRef<{ x: number; y: number } | null>(null);
  const [vazio, setVazio] = useState(true);

  // Última assinatura em alta resolução: ao girar o celular a tela muda de largura e o canvas é refeito; a assinatura
  // é desenhada de novo no tamanho novo (antes ela sumia).
  const guardada = useRef<HTMLCanvasElement | null>(null);
  const largura = useRef(0);

  // Ajusta o desenho à largura da tela do aparelho (nítido em telas de alta densidade).
  useEffect(() => {
    const c = ref.current!;
    const ajustar = () => {
      const r = c.getBoundingClientRect();
      if (r.width === largura.current) return; // só a altura da barra do navegador mudou
      largura.current = r.width;
      const d = window.devicePixelRatio || 1;
      c.width = Math.round(r.width * d); c.height = Math.round(r.height * d);
      const ctx = c.getContext('2d')!;
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, r.width, r.height);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 2.4; ctx.strokeStyle = '#0f172a';
      const g = guardada.current;
      if (g) {
        // Mantém a proporção e centraliza.
        const e = Math.min(c.width / g.width, c.height / g.height);
        const w = g.width * e, h = g.height * e;
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(g, (c.width - w) / 2, (c.height - h) / 2, w, h); ctx.restore();
      }
    };
    ajustar();
    const ro = new ResizeObserver(ajustar);
    ro.observe(c);
    window.addEventListener('orientationchange', ajustar);
    return () => { ro.disconnect(); window.removeEventListener('orientationchange', ajustar); };
  }, []);

  const ponto = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const exportar = () => {
    // Reduz para no máximo 600 px de largura (o PNG fica com poucos KB).
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    const escala = Math.min(1, 600 / r.width);
    const s = document.createElement('canvas');
    s.width = Math.round(r.width * escala); s.height = Math.round(r.height * escala);
    s.getContext('2d')!.drawImage(c, 0, 0, s.width, s.height);
    const g = document.createElement('canvas');
    g.width = c.width; g.height = c.height; g.getContext('2d')!.drawImage(c, 0, 0);
    guardada.current = g;
    onChange(s.toDataURL('image/png'));
  };
  const limpar = () => {
    const c = ref.current!; const r = c.getBoundingClientRect(); const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, r.width, r.height);
    guardada.current = null;
    setVazio(true); onChange(null);
  };

  return (
    <div>
      <div className="relative">
        <canvas
          ref={ref}
          className="h-44 w-full touch-none rounded-lg border-2 border-dashed border-slate-300 bg-white dark:border-marinho-500"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); desenhando.current = true; ultimo.current = ponto(e); }}
          onPointerMove={(e) => {
            if (!desenhando.current || !ultimo.current) return;
            const p = ponto(e); const ctx = ref.current!.getContext('2d')!;
            ctx.beginPath(); ctx.moveTo(ultimo.current.x, ultimo.current.y); ctx.lineTo(p.x, p.y); ctx.stroke();
            ultimo.current = p; if (vazio) setVazio(false);
          }}
          onPointerUp={() => { if (desenhando.current && !vazio) exportar(); desenhando.current = false; ultimo.current = null; }}
          onPointerCancel={() => { desenhando.current = false; ultimo.current = null; }}
        />
        {vazio && <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">Assine aqui com o dedo</span>}
        <div className="pointer-events-none absolute bottom-8 left-6 right-6 border-b border-slate-300" />
      </div>
      <button type="button" onClick={limpar} className="mt-1 inline-flex items-center gap-1 text-xs text-suave hover:text-texto"><Eraser size={13} /> Limpar assinatura</button>
    </div>
  );
}
