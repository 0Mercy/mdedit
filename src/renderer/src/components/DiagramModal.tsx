import mermaid from 'mermaid'
import { Maximize2, Minimize2, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent, type WheelEvent } from 'react'

interface DiagramModalProps {
  source: string
  onClose: () => void
}

let modalMermaidCounter = 0

export function DiagramModal({ source, onClose }: DiagramModalProps) {
  const [svgHtml, setSvgHtml] = useState('')
  const [scale, setScale] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const draggingRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(
    null
  )

  useEffect(() => {
    mermaid.initialize({
      startOnLoad: false,
      theme: 'neutral',
      securityLevel: 'strict'
    })
    const id = `mdedit-diagram-modal-${++modalMermaidCounter}`
    let cancelled = false
    void mermaid
      .render(id, source)
      .then(({ svg }) => {
        if (!cancelled) setSvgHtml(svg)
      })
      .catch(() => {
        if (!cancelled) setSvgHtml('<p style="color:#d93025">图表渲染失败</p>')
      })
    return () => {
      cancelled = true
    }
  }, [source])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === '=' || e.key === '+') {
        setScale((s) => Math.min(4, Number((s * 1.25).toFixed(2))))
      } else if (e.key === '-') {
        setScale((s) => Math.max(0.25, Number((s / 1.25).toFixed(2))))
      } else if (e.key === '0') {
        setScale(1)
        setPan({ x: 0, y: 0 })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    e.preventDefault()
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12
    setScale((s) => Math.min(4, Math.max(0.25, Number((s * factor).toFixed(3)))))
  }

  const handleMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    draggingRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      panX: pan.x,
      panY: pan.y
    }
  }

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const drag = draggingRef.current
    if (!drag) return
    setPan({
      x: drag.panX + (e.clientX - drag.startX),
      y: drag.panY + (e.clientY - drag.startY)
    })
  }

  const handleMouseUp = () => {
    draggingRef.current = null
  }

  return (
    <div className="diagram-modal-backdrop" role="dialog" aria-modal="true" aria-label="图表全屏查看">
      <div className="diagram-modal-toolbar">
        <span className="diagram-modal-zoom">{Math.round(scale * 100)}%</span>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setScale((s) => Math.max(0.25, Number((s / 1.25).toFixed(2))))}
          title="缩小 (-)"
        >
          <ZoomOut size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => {
            setScale(1)
            setPan({ x: 0, y: 0 })
          }}
          title="重置视图 (0)"
        >
          <RotateCcw size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setScale((s) => Math.min(4, Number((s * 1.25).toFixed(2))))}
          title="放大 (+)"
        >
          <ZoomIn size={15} />
        </button>
        <button type="button" className="icon-btn" onClick={onClose} title="关闭 (Esc)">
          <X size={15} />
        </button>
      </div>

      <div
        className="diagram-modal-stage"
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        <div
          className="diagram-modal-canvas"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`
          }}
          dangerouslySetInnerHTML={{ __html: svgHtml }}
        />
      </div>
    </div>
  )
}

void Maximize2
void Minimize2
