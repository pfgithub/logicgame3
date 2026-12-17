// WebGL2 board renderer. Every tile is one instanced quad that samples a
// sprite drawn once by the 2D cell painter, so the look stays identical.
// Signal values live in a small texture of nets, so a simulation step
// uploads only that texture and panning uploads nothing at all.
import { glyph, theme, rgba, chipPicture } from './render.mjs'

// A sprite covers a tile plus a margin, since leads and glows overhang.
const PAD = 0.125,
  SPAN = 1 + 2 * PAD
// Detailed sprites for close zoom, and small ones for four coarser levels
// of detail, each with four signal states (horizontal and vertical lanes).
const LEVELS = [4, 6, 9, 12]
const NET_WIDTH = 2048

const VERTEX = `#version 300 es
in vec2 corner;
in vec2 pos;
in uint sprite;
in uint hNet;
in uint vNet;
uniform vec4 view; // cx, cy, size, unused (CSS pixels)
uniform vec2 screen; // CSS pixels
uniform sampler2D nets;
uniform int level; // 0-3 small, 4 detailed
uniform int perRow;
uniform int perLayer;
// A chip's tiles are drawn from one mesh per chip, moved to each placement,
// with the placement's nets numbered from netBase.
uniform vec2 offset;
uniform uint netBase;
out vec3 uv;
float net(uint i) {
  if (i == 0u) return 0.0;
  i += netBase;
  return texelFetch(nets, ivec2(int(i) % ${NET_WIDTH}, int(i) / ${NET_WIDTH}), 0).r;
}
void main() {
  vec2 p = (pos + offset - view.xy + (corner - 0.5) * ${SPAN.toFixed(3)}) * view.z + screen * 0.5;
  gl_Position = vec4(p.x / screen.x * 2.0 - 1.0, 1.0 - p.y / screen.y * 2.0, 0.0, 1.0);
  int state = (net(hNet) > 0.5 ? 2 : 0) + (net(vNet) > 0.5 ? 1 : 0);
  int s = level == 4 ? int(sprite) * 4 + state : int(sprite) * 16 + level * 4 + state;
  int c = s % perLayer;
  uv = vec3((vec2(c % perRow, c / perRow) + corner) / float(perRow), float(s / perLayer));
}`
const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec3 uv;
uniform sampler2DArray sprites;
uniform float alpha;
out vec4 color;
void main() {
  color = texture(sprites, uv) * alpha;
}`

// Rounded rectangles for chip frames, veils and lamp areas.
const RECT_VERTEX = `#version 300 es
in vec2 corner;
in vec4 box; // left, top, width, height in tiles
in vec4 fill;
in vec4 stroke;
in vec2 shape; // radius, stroke width in tiles
uniform vec4 view;
uniform vec2 screen;
out vec2 local;
out vec2 half_;
out vec4 vFill;
out vec4 vStroke;
out vec2 vShape;
void main() {
  float grow = shape.y + 2.0 / view.z;
  vec2 size = box.zw + 2.0 * grow;
  local = (corner - 0.5) * size;
  half_ = box.zw * 0.5;
  vec2 p = (box.xy + box.zw * 0.5 + local - view.xy) * view.z + screen * 0.5;
  gl_Position = vec4(p.x / screen.x * 2.0 - 1.0, 1.0 - p.y / screen.y * 2.0, 0.0, 1.0);
  vFill = fill;
  vStroke = stroke;
  vShape = shape;
}`
const RECT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 local;
in vec2 half_;
in vec4 vFill;
in vec4 vStroke;
in vec2 vShape;
uniform float alpha;
out vec4 color;
void main() {
  float r = min(vShape.x, min(half_.x, half_.y));
  vec2 q = abs(local) - half_ + r;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  float aa = fwidth(d);
  float inside = 1.0 - smoothstep(-aa * 0.5, aa * 0.5, d);
  float w = vShape.y * 0.5;
  float edge = w > 0.0 ? 1.0 - smoothstep(w - aa * 0.5, w + aa * 0.5, abs(d)) : 0.0;
  vec4 f = vec4(vFill.rgb * vFill.a, vFill.a) * inside;
  vec4 s = vec4(vStroke.rgb * vStroke.a, vStroke.a) * edge;
  color = (s + f * (1.0 - s.a)) * alpha;
}`

// A chip seen from far away: its picture at one texel per tile.
const PICTURE_VERTEX = `#version 300 es
in vec2 corner;
uniform vec4 view;
uniform vec2 screen;
uniform vec4 box; // left, top, width, height in tiles
out vec2 uv;
void main() {
  uv = corner;
  vec2 p = (box.xy - 0.5 + corner * box.zw - view.xy) * view.z + screen * 0.5;
  gl_Position = vec4(p.x / screen.x * 2.0 - 1.0, 1.0 - p.y / screen.y * 2.0, 0.0, 1.0);
}`
const PICTURE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D picture;
uniform float alpha;
out vec4 color;
void main() {
  color = texture(picture, uv) * alpha;
}`

// Grid lines, matching the 2D board: one CSS pixel wide, a heavier line
// every eighth, and coarser spacing when zoomed out.
const GRID_VERTEX = `#version 300 es
in vec2 corner;
void main() { gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0); }`
const GRID_FRAGMENT = `#version 300 es
precision highp float;
uniform vec4 view;
uniform vec2 screen;
uniform float ratio;
uniform float stride;
uniform vec4 minor;
uniform vec4 major;
uniform float alpha;
out vec4 color;
float line(float css, float origin) {
  float step_ = view.z * stride;
  float i = floor((css - origin) / step_);
  float at = origin + i * step_;
  float n = i * stride;
  if (css - at >= 1.0) return 0.0;
  return mod(n, stride * 8.0) < 0.5 ? 2.0 : 1.0;
}
void main() {
  vec2 css = vec2(gl_FragCoord.x, float(screen.y * ratio) - gl_FragCoord.y) / ratio;
  vec2 origin = screen * 0.5 - view.xy * view.z - view.z * 0.5;
  float k = max(line(css.x, origin.x), line(css.y, origin.y));
  if (k == 0.0) discard;
  vec4 c = k > 1.5 ? major : minor;
  color = vec4(c.rgb, 1.0) * alpha;
}`

function compileProgram(gl, vs, fs) {
  const p = gl.createProgram()
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ]) {
    const s = gl.createShader(type)
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s))
    gl.attachShader(p, s)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p))
  const u = {}
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i).name
    u[name] = gl.getUniformLocation(p, name)
  }
  return { p, u, a: (name) => gl.getAttribLocation(p, name) }
}

// Sprites in a texture array, drawn on demand and uploaded per layer.
class Atlas {
  constructor(gl, px, perGlyph, draw) {
    this.gl = gl
    this.px = px
    this.perGlyph = perGlyph
    this.draw = draw
    this.layerPx = 2048
    this.perRow = this.layerPx / px
    this.perLayer = this.perRow * this.perRow
    this.reset()
  }
  reset() {
    this.layers = []
    this.dirty = new Set()
    // Sprites drawn since the last upload, as [layer, x, y].
    this.fresh = []
    this.count = 0
    this.capacity = 0
    if (this.texture) this.gl.deleteTexture(this.texture)
    this.texture = null
  }
  add(cell) {
    const gl = this.gl
    for (let i = 0; i < this.perGlyph; i++) {
      const s = this.count * this.perGlyph + i,
        layer = Math.floor(s / this.perLayer),
        c = s % this.perLayer
      if (!this.layers[layer]) {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = this.layerPx
        this.layers[layer] = canvas.getContext('2d')
      }
      const g = this.layers[layer]
      const x = (c % this.perRow) * this.px,
        y = Math.floor(c / this.perRow) * this.px
      g.save()
      g.beginPath()
      g.rect(x, y, this.px, this.px)
      g.clip()
      g.clearRect(x, y, this.px, this.px)
      g.translate(x + this.px / 2, y + this.px / 2)
      g.scale(this.px / SPAN, this.px / SPAN)
      this.draw(g, cell, i)
      g.restore()
      this.dirty.add(layer)
      this.fresh.push([layer, x, y])
    }
    return this.count++
  }
  upload() {
    const gl = this.gl
    if (!this.dirty.size) return
    if (this.layers.length > this.capacity) {
      if (this.texture) gl.deleteTexture(this.texture)
      this.capacity = Math.max(1, this.layers.length * 2)
      this.texture = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture)
      const levels = Math.log2(this.layerPx) + 1
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.RGBA8, this.layerPx, this.layerPx, this.capacity)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      this.dirty = new Set(this.layers.keys())
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    // A few new sprites go up on their own, each with its smaller copies
    // made by halving, instead of the whole layer and all its mipmaps.
    if (this.fresh.length * this.px * this.px < (this.layerPx * this.layerPx) / 8) {
      for (const [layer, x, y] of this.fresh) this.send(layer, x, y)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      this.dirty.clear()
      this.fresh = []
      return
    }
    for (const layer of this.dirty)
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY,
        0,
        0,
        0,
        layer,
        this.layerPx,
        this.layerPx,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        this.layers[layer].canvas,
      )
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY)
    this.dirty.clear()
    this.fresh = []
  }
  send(layer, x, y) {
    const gl = this.gl
    let source = this.layers[layer].canvas,
      sx = x,
      sy = y,
      from = this.px
    for (let level = 0, n = this.px; n >= 1; level++, n >>= 1) {
      const c = document.createElement('canvas')
      c.width = c.height = n
      c.getContext('2d').drawImage(source, sx, sy, from, from, 0, 0, n, n)
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, x >> level, y >> level, layer, n, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, c)
      source = c
      sx = sy = 0
      from = n
    }
  }
}

// Everything that changes how a cell looks, apart from its signals.
function glyphKey(v) {
  return (
    v.kind +
    '|' +
    ((v.internal || 0) | (v.mask || 0)) +
    '|' +
    (v.lamp ? 1 : 0) +
    (v.inside ? 1 : 0) +
    (v.pin ? 1 : 0) +
    (v.source ? 1 : 0) +
    (v.input ? 1 : 0) +
    '|' +
    (v.tint || '') +
    '|' +
    (v.kind === 'port' ? v.name : '') +
    '|' +
    (v.type || '') +
    '|' +
    (v.dir || 0) +
    '|' +
    (v.width || 1) +
    ',' +
    (v.width2 || 1) +
    (v.kind === 'tap' ? '|' + v.lo + ':' + v.hi : '')
  )
}

const STRIDE = 20 // x, y as floats; sprite, horizontal net, vertical net as uints

export function createGpu(canvas) {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false })
  if (!gl) return null
  const tiles = compileProgram(gl, VERTEX, FRAGMENT)
  const rects = compileProgram(gl, RECT_VERTEX, RECT_FRAGMENT)
  const grid = compileProgram(gl, GRID_VERTEX, GRID_FRAGMENT)
  const quad = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, quad)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)

  const pictures = compileProgram(gl, PICTURE_VERTEX, PICTURE_FRAGMENT)
  const pictureVao = gl.createVertexArray()
  gl.bindVertexArray(pictureVao)
  gl.bindBuffer(gl.ARRAY_BUFFER, quad)
  gl.enableVertexAttribArray(pictures.a('corner'))
  gl.vertexAttribPointer(pictures.a('corner'), 2, gl.FLOAT, false, 0, 0)
  gl.bindVertexArray(null)
  let chipTextures = new Map()
  function chipTexture(e) {
    let tex = chipTextures.get(e)
    if (tex) return tex
    tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, chipPicture(e, themeKey).canvas)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    chipTextures.set(e, tex)
    return tex
  }
  // Far away, each chip's insides are one picture instead of its tiles.
  function drawPictures(view, screen, alpha) {
    gl.useProgram(pictures.p)
    gl.uniform4fv(pictures.u.view, view)
    gl.uniform2fv(pictures.u.screen, screen)
    gl.uniform1f(pictures.u.alpha, alpha)
    gl.uniform1i(pictures.u.picture, 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindVertexArray(pictureVao)
    const halfW = screen[0] / 2 / view[2] + 2,
      halfH = screen[1] / 2 / view[2] + 2
    for (const R of regions) {
      const b = R.box
      if (b.left > view[0] + halfW || b.right < view[0] - halfW) continue
      if (b.top > view[1] + halfH || b.bottom < view[1] - halfH) continue
      gl.bindTexture(gl.TEXTURE_2D, chipTexture(R.e))
      gl.uniform4f(pictures.u.box, b.left, b.top, b.w, b.h)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
  }
  const gridVao = gl.createVertexArray()
  gl.bindVertexArray(gridVao)
  gl.enableVertexAttribArray(grid.a('corner'))
  gl.vertexAttribPointer(grid.a('corner'), 2, gl.FLOAT, false, 0, 0)
  gl.bindVertexArray(null)
  const glyphs = new Map()
  let themeKey = ''
  const large = new Atlas(gl, 128, 4, (g, v, i) => glyph(g, v, !!(i & 2), !!(i & 1), 64))
  const small = new Atlas(gl, 32, 16, (g, v, i) =>
    glyph(g, v, !!(i & 2), !!(i & 1), LEVELS[i >> 2]),
  )
  function glyphOf(v) {
    const k = glyphKey(v)
    let id = glyphs.get(k)
    if (id === undefined) {
      id = large.add(v)
      small.add(v)
      glyphs.set(k, id)
    }
    return id
  }

  const spare = []
  function layer() {
    if (spare.length) return spare.pop()
    const vao = gl.createVertexArray(),
      buffer = gl.createBuffer()
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, quad)
    gl.enableVertexAttribArray(tiles.a('corner'))
    gl.vertexAttribPointer(tiles.a('corner'), 2, gl.FLOAT, false, 0, 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    const attr = (name, size, offset, int) => {
      const at = tiles.a(name)
      gl.enableVertexAttribArray(at)
      if (int) gl.vertexAttribIPointer(at, size, gl.UNSIGNED_INT, STRIDE, offset)
      else gl.vertexAttribPointer(at, size, gl.FLOAT, false, STRIDE, offset)
      gl.vertexAttribDivisor(at, 1)
    }
    attr('pos', 2, 0)
    attr('sprite', 1, 8, true)
    attr('hNet', 1, 12, true)
    attr('vNet', 1, 16, true)
    gl.bindVertexArray(null)
    return { vao, buffer, count: 0 }
  }

  function rectLayer() {
    const vao = gl.createVertexArray(),
      buffer = gl.createBuffer()
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, quad)
    gl.enableVertexAttribArray(rects.a('corner'))
    gl.vertexAttribPointer(rects.a('corner'), 2, gl.FLOAT, false, 0, 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    let offset = 0
    for (const [name, size] of [
      ['box', 4],
      ['fill', 4],
      ['stroke', 4],
      ['shape', 2],
    ]) {
      const at = rects.a(name)
      gl.enableVertexAttribArray(at)
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 14 * 4, offset)
      gl.vertexAttribDivisor(at, 1)
      offset += size * 4
    }
    gl.bindVertexArray(null)
    return { vao, buffer, count: 0 }
  }
  const below = rectLayer(),
    veils = rectLayer(),
    above = rectLayer()

  const netTexture = gl.createTexture()
  let netRows = 0
  // Nets are numbered once and kept across layouts, so a chunk's instances
  // stay valid until its tiles change. A new generation renumbers everything.
  let built = null,
    nets = [[]],
    netIndex = new Map(),
    stamped = null,
    generation = 0,
    live = -1
  // The instances of each chunk of tiles, under and over the veil, kept while
  // the board being drawn still has that chunk.
  let resident = new Map()
  // One mesh for each chip and turn, shared by its placements. A mesh numbers
  // its own nets from 1; a placement on screen gets a block of board nets
  // for them, read under its own prefix.
  let meshes = new Map(),
    blocks = new Map(),
    regions = []

  function netOf(prefix, list) {
    if (!list?.length) return 0
    const k = prefix + '\u0001' + list.join(',')
    let i = netIndex.get(k)
    if (i === undefined) {
      i = nets.length
      nets.push(list.map((n) => prefix + n))
      netIndex.set(k, i)
    }
    return i
  }

  function fill(target, list) {
    const n = list.length / 5
    const data = new ArrayBuffer(n * STRIDE),
      f = new Float32Array(data),
      u = new Uint32Array(data)
    for (let j = 0; j < n; j++) {
      f[j * 5] = list[j * 5]
      f[j * 5 + 1] = list[j * 5 + 1]
      u[j * 5 + 2] = list[j * 5 + 2]
      u[j * 5 + 3] = list[j * 5 + 3]
      u[j * 5 + 4] = list[j * 5 + 4]
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    target.count = n
  }
  function chunkEntry(c) {
    const lists = [[], []]
    let x = 0,
      y = 0
    for (const v of c.cells || []) {
      if (!v) continue
      x = v.x - (v.x & 31)
      y = v.y - (v.y & 31)
      if (v.kind === 'fill') continue
      const prefix = v.prefix || ''
      lists[v.inside && !v.pin ? 0 : 1].push(v.x, v.y, glyphOf(v), netOf(prefix, v.h), netOf(prefix, v.v))
    }
    const layers = lists.map((list) => {
      if (!list.length) return null
      const target = layer()
      fill(target, list)
      return target
    })
    return { generation, x, y, layers }
  }
  function renumber() {
    generation++
    nets = [[]]
    netIndex = new Map()
    live = -1
    for (const m of meshes.values()) if (m.layer) spare.push(m.layer)
    meshes = new Map()
    blocks = new Map()
  }
  function meshOf(e) {
    let m = meshes.get(e)
    if (m) return m
    const local = new Map(),
      lists = []
    const id = (rel, list) => {
      if (!list?.length) return 0
      const k = rel + '\u0001' + list.join(',')
      if (!local.has(k)) {
        lists.push([rel, list])
        local.set(k, lists.length)
      }
      return local.get(k)
    }
    const list = []
    for (const v of e.list)
      if (v.kind !== 'fill') list.push(v.x, v.y, glyphOf(v), id(v.rel, v.h), id(v.rel, v.v))
    m = { lists, layer: null }
    if (list.length) fill((m.layer = layer()), list)
    meshes.set(e, m)
    return m
  }
  // Give each chip on screen its nets, the first time it is seen.
  function claimNets(view, screen) {
    const halfW = screen[0] / 2 / view[2] + 2,
      halfH = screen[1] / 2 / view[2] + 2
    let grew = false
    for (const R of regions) {
      const b = R.box
      if (b.left > view[0] + halfW || b.right < view[0] - halfW) continue
      if (b.top > view[1] + halfH || b.bottom < view[1] - halfH) continue
      const m = meshOf(R.e)
      if (!m.layer || blocks.has(R)) continue
      blocks.set(R, nets.length - 1)
      for (const [rel, list] of m.lists) nets.push(list.map((n) => R.id + '.' + rel + n))
      grew = true
    }
    if (grew) stamped = null
  }
  function release(e) {
    for (const target of e.layers) if (target) spare.push(target)
  }
  function build(board) {
    // Numbering grows as tiles change; start over once most numbers are stale.
    if (nets.length > 4 * live + 4096) renumber()
    const next = new Map()
    for (const c of board.cells.chunks.values()) {
      let e = resident.get(c)
      if (e && e.generation !== generation) {
        release(e)
        e = null
      }
      next.set(c, e || chunkEntry(c))
    }
    for (const [c, e] of resident) if (next.get(c) !== e) release(e)
    resident = next
    regions = board.cells.regions()
    large.upload()
    small.upload()
    built = board
    stamped = null
  }

  // Read every net's drivers once per simulation state.
  function signals(vm, stamp) {
    const key = stamp
    if (stamped && stamped.vm === vm && stamped.key === key) return
    const rows = Math.max(1, Math.ceil(nets.length / NET_WIDTH))
    const values = new Uint8Array(rows * NET_WIDTH)
    if (vm)
      for (let i = 1; i < nets.length; i++) {
        const list = nets[i]
        for (let j = 0; j < list.length; j++) {
          let on = 0
          try {
            on = vm.read(list[j])
          } catch {}
          if (on) {
            values[i] = 255
            break
          }
        }
      }
    gl.bindTexture(gl.TEXTURE_2D, netTexture)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    if (rows !== netRows) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, NET_WIDTH, rows, 0, gl.RED, gl.UNSIGNED_BYTE, values)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      netRows = rows
    } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NET_WIDTH, rows, gl.RED, gl.UNSIGNED_BYTE, values)
    stamped = { vm, key }
  }

  function fillRects(target, list) {
    const data = new Float32Array(list.length * 14)
    list.forEach((r, i) => data.set(r, i * 14))
    gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
    target.count = list.length
  }

  function drawRects(target, view, screen, alpha) {
    if (!target.count) return
    gl.useProgram(rects.p)
    gl.uniform4fv(rects.u.view, view)
    gl.uniform2fv(rects.u.screen, screen)
    gl.uniform1f(rects.u.alpha, alpha)
    gl.bindVertexArray(target.vao)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, target.count)
  }

  function drawTiles(which, view, screen, level, alpha, far) {
    const atlas = level === 4 ? large : small
    gl.useProgram(tiles.p)
    gl.uniform4fv(tiles.u.view, view)
    gl.uniform2fv(tiles.u.screen, screen)
    gl.uniform1i(tiles.u.level, level)
    gl.uniform1i(tiles.u.perRow, atlas.perRow)
    gl.uniform1i(tiles.u.perLayer, atlas.perLayer)
    gl.uniform1f(tiles.u.alpha, alpha)
    gl.uniform2f(tiles.u.offset, 0, 0)
    gl.uniform1ui(tiles.u.netBase, 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, netTexture)
    gl.uniform1i(tiles.u.nets, 0)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, atlas.texture)
    gl.uniform1i(tiles.u.sprites, 1)
    gl.activeTexture(gl.TEXTURE0)
    // Only chunks that reach the screen, with a tile of margin for glows.
    const halfW = screen[0] / 2 / view[2] + 2,
      halfH = screen[1] / 2 / view[2] + 2
    for (const e of resident.values()) {
      const target = e.layers[which]
      if (!target) continue
      if (e.x > view[0] + halfW || e.x + 32 < view[0] - halfW) continue
      if (e.y > view[1] + halfH || e.y + 32 < view[1] - halfH) continue
      gl.bindVertexArray(target.vao)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, target.count)
    }
    // Every chip's insides are under its veil.
    if (which === 0 && !far)
      for (const R of regions) {
        const base = blocks.get(R)
        if (base === undefined) continue
        const b = R.box
        if (b.left > view[0] + halfW || b.right < view[0] - halfW) continue
        if (b.top > view[1] + halfH || b.bottom < view[1] - halfH) continue
        const m = meshOf(R.e)
        gl.uniform2f(tiles.u.offset, R.x, R.y)
        gl.uniform1ui(tiles.u.netBase, base)
        gl.bindVertexArray(m.layer.vao)
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m.layer.count)
      }
    gl.uniform2f(tiles.u.offset, 0, 0)
    gl.uniform1ui(tiles.u.netBase, 0)
  }

  return {
    // rectangles: { below, veils, above } lists of [left, top, w, h, fill4, stroke4, radius, width]
    draw({ board, vm, stamp, cx, cy, size, rectangles, alpha = 1, gridAlpha = 1 }) {
      const w = canvas.clientWidth,
        h = canvas.clientHeight,
        ratio = devicePixelRatio || 1
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        canvas.width = Math.round(w * ratio)
        canvas.height = Math.round(h * ratio)
      }
      const colors = theme()
      if (colors.key !== themeKey) {
        themeKey = colors.key
        glyphs.clear()
        large.reset()
        small.reset()
        renumber()
        for (const tex of chipTextures.values()) gl.deleteTexture(tex)
        chipTextures = new Map()
        built = null
      }
      if (board !== built) build(board)
      const far = size < 4
      if (!far) claimNets([cx, cy, size], [w, h])
      // How many nets a board needed, measured on the first frame after
      // renumbering.
      if (live < 0) live = nets.length
      large.upload()
      small.upload()
      signals(vm, stamp)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      const view = [cx, cy, size, 0],
        screen = [w, h]
      // Grid
      let stride = 1
      while (size * stride < 7) stride *= 4
      gl.useProgram(grid.p)
      gl.uniform4fv(grid.u.view, view)
      gl.uniform2fv(grid.u.screen, screen)
      gl.uniform1f(grid.u.ratio, ratio)
      gl.uniform1f(grid.u.stride, stride)
      gl.uniform4fv(grid.u.minor, rgba(colors.dark ? '#1e2734' : '#e1e7f0'))
      gl.uniform4fv(grid.u.major, rgba(colors.dark ? '#293447' : '#c5d1e2'))
      gl.uniform1f(grid.u.alpha, gridAlpha)
      gl.bindVertexArray(gridVao)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

      fillRects(below, rectangles.below)
      fillRects(veils, rectangles.veils)
      fillRects(above, rectangles.above)
      const level = size >= 14 ? 4 : size >= 10 ? 3 : size >= 8 ? 2 : size >= 5 ? 1 : 0
      drawRects(below, view, screen, alpha)
      drawTiles(0, view, screen, level, alpha, far)
      if (far) drawPictures(view, screen, alpha)
      drawRects(veils, view, screen, 1)
      drawTiles(1, view, screen, level, alpha)
      drawRects(above, view, screen, 1)
    },
    // Redraw every sprite, for example once web fonts have loaded.
    refresh() {
      themeKey = ''
    },
  }
}
