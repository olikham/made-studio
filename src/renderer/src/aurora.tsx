import { useEffect, useRef } from 'react'

/** Reads a CSS colour (any syntax, custom properties resolved) as 0–1 RGB. */
function rgbOf(cssColor: string): [number, number, number] {
  const probe = document.createElement('span')
  probe.style.color = cssColor
  document.body.appendChild(probe)
  const resolved = getComputedStyle(probe).color
  probe.remove()
  const c = document.createElement('canvas').getContext('2d')!
  c.fillStyle = resolved
  c.fillRect(0, 0, 1, 1)
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data
  return [r / 255, g / 255, b / 255]
}

const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'
// Domain-warped noise drawn as slow swirling ribbons of light in the accent and a companion hue,
// with a soft pool of light that follows the pointer.
const FRAG = `precision mediump float;
uniform vec2 uRes;uniform float uTime;uniform vec3 uA;uniform vec3 uB;uniform vec3 uBg;uniform vec2 uMouse;uniform float uLight;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),u.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),u.x),u.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes;float ar=uRes.x/uRes.y;vec2 p=vec2(uv.x*ar,uv.y)*1.5;
  float t=uTime*.035;
  vec2 q=vec2(fbm(p+vec2(0.,t)),fbm(p+vec2(5.2,1.3)-t));
  vec2 r=vec2(fbm(p+3.*q+vec2(1.7,9.2)+t*1.6),fbm(p+3.*q+vec2(8.3,2.8)-t*1.2));
  float f=fbm(p+3.2*r);
  float ribbon=pow(smoothstep(.25,.95,f),1.6)*1.9;
  vec3 col=mix(uA,uB,smoothstep(.35,1.05,length(q)*.8+r.y*.3));
  // Brightest along the top left, fading toward the bottom right, like light through a window.
  float fall=smoothstep(1.55,.1,(1.-uv.y)*1.1+uv.x*.55);
  vec2 m=vec2(uMouse.x*ar,uMouse.y);float pool=exp(-3.2*distance(vec2(uv.x*ar,uv.y),m));
  float k=ribbon*(.35+.65*fall)+pool*.22;
  vec3 c=uLight>.5?mix(uBg,col,clamp(k*.32,0.,.5)):uBg+col*k*.6;
  gl_FragColor=vec4(c+(h(gl_FragCoord.xy+t)-.5)/255.,1.);
}`

/** The light behind the whole window: a living aurora in the accent's colours. Holds still for reduced motion. */
export function Aurora({ theme, accent }: { theme?: string; accent?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: false })
    if (!gl) return
    const shader = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s }
    const prog = gl.createProgram()!
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG))
    gl.linkProgram(prog); gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    const u = (name: string) => gl.getUniformLocation(prog, name)
    const light = document.documentElement.dataset.theme === 'light'
    gl.uniform3fv(u('uA'), rgbOf('var(--accent)'))
    gl.uniform3fv(u('uB'), rgbOf('var(--aurora-b)'))
    gl.uniform3fv(u('uBg'), rgbOf('var(--chrome)'))
    gl.uniform1f(u('uLight'), light ? 1 : 0)

    const scale = 0.5
    const resize = () => {
      canvas.width = Math.max(1, Math.round(innerWidth * scale)); canvas.height = Math.max(1, Math.round(innerHeight * scale))
      gl.viewport(0, 0, canvas.width, canvas.height); gl.uniform2f(u('uRes'), canvas.width, canvas.height)
    }
    resize()
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const mouse = { x: 0.2, y: 0.8, tx: 0.2, ty: 0.8 }
    const move = (e: PointerEvent) => { mouse.tx = e.clientX / innerWidth; mouse.ty = 1 - e.clientY / innerHeight }
    const start = performance.now() - 40_000
    let raf = 0, last = 0
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw)
      if (document.hidden || now - last < 40) return // About 25 frames a second is plenty for light this slow.
      last = now
      mouse.x += (mouse.tx - mouse.x) * 0.06; mouse.y += (mouse.ty - mouse.y) * 0.06
      gl.uniform1f(u('uTime'), (now - start) / 1000); gl.uniform2f(u('uMouse'), mouse.x, mouse.y)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    addEventListener('resize', resize)
    if (still) { gl.uniform1f(u('uTime'), 40); gl.uniform2f(u('uMouse'), 0.2, 0.8); gl.drawArrays(gl.TRIANGLES, 0, 3) }
    else { addEventListener('pointermove', move); raf = requestAnimationFrame(draw) }
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', resize); removeEventListener('pointermove', move) }
  }, [theme, accent])
  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 -z-10 size-full" />
}
