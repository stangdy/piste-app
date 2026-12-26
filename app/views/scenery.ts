import { MercatorCoordinate, type CustomLayerInterface, type GeoJSONSource, type Map } from 'maplibre-gl'
import { cabinsOn, carpetPace, carsOn, hangOn, shuttle, sideOf, track, type Cable, type Spot } from '../../core/cable.ts'
import type { LiftStyle, ResortPack } from '../../core/resort.ts'
import type { LatLon } from '../../core/types.ts'
import { EIGHTH, FULL, shareOf, treesAlong, type Scenery } from '../../core/scenery.ts'
import { clearing } from '../../core/signs.ts'
import { fleet, loop, placeOn, type Loop, type Place, type Vehicle } from '../../core/traffic.ts'
import { boughTree, CAR_PAINT, chalets, CORNER, funicularCar, hanging, liftWorks, photoSign, tree, vehicle } from './shapes.ts'

/** Something extra to draw on a map, among its own layers. */
export interface Drawing {
  layer: CustomLayerInterface
  /** The layer of the map's own that it goes under. */
  under: string
  /** Lifts it draws in the air in 3D, by their line: the map's own line for them, on the ground, is put away. */
  inTheAir: number[]
  /** Steps back, so that a route stands out. */
  fade(on: boolean): void
  /** Takes away the trees along these paths, so none hides the route. An empty list brings them back. */
  clear(paths: LatLon[][]): void
  /** Darkens what stands in the shade: a picture of it over the resort's box (app/sun.ts), or none. */
  shade(url: string | null): void
}

/** Lifts that are closed, by name: their chairs hang still. */
let stopped = new Set<string>()
export function stopLifts(names: Iterable<string>) {
  stopped = new Set(names)
}

/** Hangs from a cable, which is drawn in the air: not a carpet or a train. */
const hangs = (style: LiftStyle) => style.type !== 'carpet' && style.type !== 'train'

/** Trees look better a little taller than they are. */
const STRETCH = 1.25
const CHAIR_SIZE = 1.25
/** People on a moving carpet stand this far apart. Metres. */
const RIDERS_APART = 6
/** Cars at their real size are lost among the buildings, so they are drawn a little bigger. */
const CAR_SIZE = 2.2
/** The trees are stored a square at a time, this many to a side. */
const SQUARES = 16
/** Further off, where a tree is only a few pixels tall, fewer of them look the same. */
const ALL_FROM = 9 // pixels
const FEWEST = 0.4
/** Nearer than this a tree has boughs; further off nobody could tell, and the simple shape is quicker to draw. */
const BOUGHS_FROM = 24 // pixels
/** Trees are from this much slimmer to this much wider than their height would make them. */
const [SLIMMEST, WIDEST] = [0.6, 1.25]
/** Chairs move only where they can be made out: this many pixels to a metre. */
const VISIBLE = 0.3
const FRAME = 33 // milliseconds
/** Speeds on main roads and on small ones. Metres a second. */
const MAIN_SPEED = 11
const SMALL_SPEED = 7
/** How far apart cars are on main roads and on small ones, round the whole loop. Metres. */
const MAIN_APART = 220
const SMALL_APART = 600
/** Main roads at least this long have a bus going up and down. Metres. */
const BUS_ROUTE = 2500
/** Shorter roads have no traffic: they would only be cars turning round. Metres. */
const SHORTEST_ROAD = 120
/** Wheels on the road, not in it, where the map's ground differs a little. Metres. */
const TYRES_UP = 0.3
/** The lifts rest this long after the last touch, to spare the battery. Milliseconds. */
const REST = 60_000
/** A funicular's cars wait this long at each end. Seconds. */
const FUNICULAR_WAIT = 25
/** A cable car's cabins wait this long at each end. Seconds. */
const CABIN_WAIT = 40
/** A tunnel's cars show as lights on the map, moved this often. Milliseconds. */
const LIGHTS_EVERY = 100
const LIGHTS = 'tunnel-lights'
/** Trees this close to a route are taken away while it shows, so that none stands in front of it. Metres. */
const CLEAR = 30

// In the shade, the same deep blue as the shade on the ground, as strongly.
const FRAGMENT = `#version 300 es
precision mediump float;
uniform float fade;
uniform sampler2D shade;
uniform float shading;
in vec3 colour;
in vec2 spot;
out vec4 result;
void main() {
  vec3 seen = mix(colour, vec3(.87, .91, .95), fade * .55);
  float dark = shading * texture(shade, clamp(spot, 0., 1.)).a;
  result = vec4(mix(seen, vec3(${(18 / 255).toFixed(3)}, ${(32 / 255).toFixed(3)}, ${(66 / 255).toFixed(3)}), dark), 1.);
}`
const vertex = (inputs: string, main: string) => `#version 300 es
uniform mat4 matrix;
uniform float lifted;
uniform vec2 area;
in vec4 corner;
in vec3 paint;
${inputs}
out vec3 colour;
out vec2 spot;
void main() { colour = paint; vec3 place; ${main} spot = place.xy / area; gl_Position = matrix * vec4(place, 1.); }`
const STANDING = vertex('', 'place = vec3(corner.xy, corner.z * lifted + corner.w);')
const TREES = vertex(
  'in vec4 at; uniform vec2 size;',
  `float tall = at.w * ${((FULL / 5) * STRETCH).toFixed(1)};
   place = vec3(at.xy * size, at.z * ${(FULL / EIGHTH).toFixed(3)} * lifted - 1.) + vec3(corner.xy * mix(${SLIMMEST.toFixed(2)}, ${WIDEST.toFixed(2)}, fract(at.x * 331. + at.y * 1277.)), corner.w) * tall;
   colour *= .9 + .16 * fract(at.x * 917. + at.y * 613.);
   // From straight above there is less frost to see, and the forest would look black.
   colour = mix(mix(colour, vec3(.5, .64, .58), .4), colour, lifted);`,
)
const DRIVING = vertex(
  'in vec4 at; in vec2 way;',
  `vec3 part = vec3(corner.xy, corner.w) * ${CAR_SIZE.toFixed(2)};
   place = vec3(at.xy + vec2(part.x * way.x - part.y * way.y, part.x * way.y + part.y * way.x), at.z * lifted + at.w + part.z);`,
)
/** Placed and turned, at their own size. */
const PLACED = vertex(
  'in vec4 at; in vec2 way;',
  `vec3 part = vec3(corner.xy, corner.w);
   place = vec3(at.xy + vec2(part.x * way.x - part.y * way.y, part.x * way.y + part.y * way.x), at.z * lifted + at.w + part.z);`,
)
const HANGING = vertex(
  'in vec4 at; in vec2 way;',
  `vec3 part = vec3(corner.xy, corner.w) * ${CHAIR_SIZE.toFixed(2)};
   place = vec3(at.xy + vec2(part.x * way.x - part.y * way.y, part.x * way.y + part.y * way.x), at.z * lifted + at.w + part.z);`,
)

/**
 * A lift's cables from afar, where they are far thinner than a pixel: drawn as lines a set width on screen, whichever
 * way they run. The map's own line for a lift is a picture laid on the ground, which breaks into steps on a steep view.
 */
const STRAND = `#version 300 es
uniform mat4 matrix;
uniform float lifted;
uniform vec2 area;
uniform vec2 screen;
uniform float wide;
uniform float nearer;
uniform vec3 tint;
in vec4 here;
in vec4 there;
in float side;
out vec3 colour;
out vec2 spot;
void main() {
  colour = tint;
  spot = here.xy / area;
  vec4 a = matrix * vec4(here.xy, here.z * lifted + here.w, 1.);
  vec4 b = matrix * vec4(there.xy, there.z * lifted + there.w, 1.);
  vec2 way = (b.xy / max(b.w, 1e-6) - a.xy / max(a.w, 1e-6)) * screen;
  way = length(way) > 1e-4 ? normalize(way) : vec2(1., 0.);
  a.xy += vec2(-way.y, way.x) * side * wide / screen * a.w;
  a.z -= nearer * a.w;
  gl_Position = a;
}`
/** From one spot to the next, as four corners and two triangles: this many numbers each. */
const STRAND_CORNER = 9
/** White under dark, as the lifts are drawn on the flat map, and just behind the chairs. Pixels across, and colours. */
const STRAND_LINES = [
  { wide: 2.8, tint: [1, 1, 1], nearer: -0.00004 },
  { wide: 1.4, tint: [0.137, 0.149, 0.184], nearer: -0.00002 },
] as const

type Attribute = [name: string, count: number, kind: 'float' | 'share' | 'colour', stride: number, offset: number, each: 0 | 1]
const CORNERS: Attribute[] = [['corner', 4, 'float', CORNER, 0, 0], ['paint', 3, 'colour', CORNER, 16, 0]]

/** One tree's place, out of all of them. */
const TREE_PLACES: Attribute[] = [['at', 4, 'share', 8, 0, 1]]

/**
 * Draws trees, buildings and working lifts. They stand on the mountain in 3D, and on the
 * flat map they are seen from straight above. `heights` names the map's source of heights.
 */
export function createScenery(pack: ResortPack, scenery: Scenery, heights: string): Drawing {
  const [south, west, north, east] = pack.terrain
  const corner = MercatorCoordinate.fromLngLat([west, north], 0)
  const far = MercatorCoordinate.fromLngLat([east, south], 0)
  const metre = MercatorCoordinate.fromLngLat([(west + east) / 2, (south + north) / 2], 0).meterInMercatorCoordinateUnits()
  const size: [number, number] = [(far.x - corner.x) / metre, (far.y - corner.y) / metre]

  const { trees } = scenery
  // Big letters for photos stand in a clearing.
  const felled = new Set((pack.signs ?? []).flatMap((sign) => {
    const { path, within } = clearing(sign)
    return treesAlong(trees, pack.terrain, [path], within)
  }))
  const heightOf = (i: number) => (felled.has(i) ? 0 : trees.height[i]!)
  const places = new Uint16Array(trees.x.length * 4)
  /** Where each square's trees begin, and its middle: metres east, south and up. */
  const squares: { first: number; count: number; middle: [number, number, number] }[] = []
  let current = -1
  for (let i = 0; i < trees.x.length; i++) {
    places.set([trees.x[i]!, trees.y[i]!, trees.ground[i]!, heightOf(i)], i * 4)
    const [column, row] = [trees.x[i]!, trees.y[i]!].map((share) => Math.min(SQUARES - 1, Math.floor((share / (FULL + 1)) * SQUARES))) as [number, number]
    if (row * SQUARES + column !== current) {
      current = row * SQUARES + column
      squares.push({ first: i, count: 0, middle: [((column + 0.5) / SQUARES) * size[0], ((row + 0.5) / SQUARES) * size[1], trees.ground[i]! / EIGHTH] })
    }
    squares.at(-1)!.count++
  }
  /** From a square's middle to its furthest tree, allowing for steep ground. Metres. */
  const REACH = Math.hypot(...size) / SQUARES / 2 + 150

  const lifts = pack.graph.edges.flatMap((edge) => {
    const style = edge.kind === 'lift' && edge.name ? pack.liftStyles[edge.name] : undefined
    if (!style) return []
    const line = edge.path.map((p): Spot => {
      const [x, y] = shareOf(p, pack.terrain)
      return [x * size[0], y * size[1], p.ele, 0]
    })
    const speed = edge.length / edge.time
    if (style.type === 'carpet') return [{ id: edge.line ?? 0, name: edge.name!, line, style: { ...style, apart: RIDERS_APART }, speed: carpetPace(speed) }]
    return [{ id: edge.line ?? 0, name: edge.name!, line, style, speed }]
  })

  // Big letters for photos: where each stands, and the way its words read, east and south.
  const signs = (pack.signs ?? []).map((sign) => {
    const [x, y] = shareOf(sign.at, pack.terrain)
    const turn = (sign.reads * Math.PI) / 180
    return { sign, x: x * size[0], y: y * size[1], way: [Math.sin(turn), -Math.cos(turn)] as const }
  })

  // Each road is a loop that its traffic drives round, the main ones busier and with a bus.
  const shapes: { kind: Vehicle; paint: number }[] = [{ kind: 'bus', paint: 0 }, ...CAR_PAINT.map((_, paint) => ({ kind: 'car' as const, paint }))]
  const traffic: { loop: Loop; speed: number; drivers: { start: number; shape: number }[] }[] = []
  let painted = 0
  for (const { main, path } of pack.roads) {
    const road: Place[] = []
    for (let i = 0; i < path.length; i += 3) {
      const [x, y] = shareOf({ lat: path[i]!, lon: path[i + 1]! }, pack.terrain)
      // Only where the 3D ground is.
      if (x < 0 || y < 0 || x > 1 || y > 1) continue
      road.push([x * size[0], y * size[1], path[i + 2]!])
    }
    if (road.length < 2) continue
    const driven = loop(road)
    const total = driven.along.at(-1)!
    if (total < 2 * SHORTEST_ROAD) continue
    const drivers = fleet(total, main ? MAIN_APART : SMALL_APART, main && total > 2 * BUS_ROUTE ? 1 : 0).map(({ kind, start }) => ({
      start,
      shape: kind === 'bus' ? 0 : 1 + (painted++ % CAR_PAINT.length),
    }))
    traffic.push({ loop: driven, speed: main ? MAIN_SPEED : SMALL_SPEED, drivers })
  }
  /** Seconds the traffic has been driving. */
  let driven = 0

  let map: Map
  let fading = 0
  let shading = 0
  let shadeTexture: WebGLTexture | null = null
  let shadeUrl: string | null = null
  /** Puts the picture of the shade where the drawing can read it, once it has loaded. */
  let loadShade = () => {}
  /** The trees taken away for a route, and whether the graphics chip has yet to hear of it. */
  let cleared: number[] = []
  let unsent = false
  let onGround = false
  let drawn = 0
  let touched = performance.now()
  let next: ReturnType<typeof setTimeout> | undefined
  /**
   * The road's own height, or the 3D ground as drawn where that is higher. The drawn ground is
   * smoother than the road, so where a road is cut into a slope it would bury the cars.
   */
  const onTheGround = (x: number, y: number, stored: number) => {
    const ground = map.queryTerrainElevation(new MercatorCoordinate(corner.x + x * metre, corner.y + y * metre).toLngLat())
    return ground === null ? stored : Math.max(stored, ground)
  }
  const wake = () => {
    touched = performance.now()
    map.triggerRepaint()
  }
  const matrix = new Float32Array(16)
  let draw = (_gl: WebGL2RenderingContext, _matrix: Float32Array, _lifted: number) => {}

  const layer: CustomLayerInterface = {
    id: 'scenery',
    type: 'custom',
    renderingMode: '3d',
    onAdd(added, context) {
      map = added
      touched = performance.now()
      const gl = context as WebGL2RenderingContext
      shadeTexture = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, shadeTexture)
      // Nothing in the shade until a picture comes.
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
      for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) {
        gl.texParameteri(gl.TEXTURE_2D, name, value)
      }
      loadShade = () => {
        const url = shadeUrl
        if (url === null) {
          shading = 0
          map.triggerRepaint()
          return
        }
        const picture = new Image()
        picture.onload = () => {
          // A newer one may have been asked for meanwhile.
          if (url !== shadeUrl) return
          gl.bindTexture(gl.TEXTURE_2D, shadeTexture)
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture)
          shading = 1
          map.triggerRepaint()
        }
        picture.src = url
      }
      loadShade()
      const program = (source: string) => {
        const made = gl.createProgram()!
        for (const [kind, text] of [[gl.VERTEX_SHADER, source], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
          const shader = gl.createShader(kind)!
          gl.shaderSource(shader, text)
          gl.compileShader(shader)
          gl.attachShader(made, shader)
        }
        gl.linkProgram(made)
        if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error(`Scenery: ${gl.getProgramInfoLog(made)}`)
        return made
      }
      const store = (data: ArrayBuffer | Uint16Array<ArrayBuffer> | null) => {
        const buffer = gl.createBuffer()!
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
        return buffer
      }
      const attach = (made: WebGLProgram, buffer: WebGLBuffer, attributes: Attribute[], skip = 0) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        for (const [name, count, kind, stride, offset, each] of attributes) {
          const slot = gl.getAttribLocation(made, name)
          gl.enableVertexAttribArray(slot)
          gl.vertexAttribPointer(slot, count, { float: gl.FLOAT, share: gl.UNSIGNED_SHORT, colour: gl.UNSIGNED_BYTE }[kind], kind !== 'float', stride, offset + skip * stride)
          gl.vertexAttribDivisor(slot, each)
        }
      }
      const arrange = (fill: () => void) => {
        const made = gl.createVertexArray()!
        gl.bindVertexArray(made)
        fill()
        gl.bindVertexArray(null)
        return made
      }

      const [standing, forest, moving, driving, placed] = [program(STANDING), program(TREES), program(HANGING), program(DRIVING), program(PLACED)]
      const lettering = signs.map(({ sign, x, y, way }) => {
        const shape = photoSign(sign)
        const [buffer, spot] = [store(shape), store(null)]
        return {
          x, y, way, spot, count: shape.byteLength / CORNER,
          shape: arrange(() => {
            attach(placed, buffer, CORNERS)
            attach(placed, spot, [['at', 4, 'float', 24, 0, 1], ['way', 2, 'float', 24, 16, 1]])
          }),
        }
      })
      const vehicles = shapes.map(({ kind, paint }) => {
        const shape = vehicle(kind, kind === 'car' ? CAR_PAINT[paint] : undefined)
        const [buffer, spots] = [store(shape), store(null)]
        return {
          spots, count: shape.byteLength / CORNER,
          shape: arrange(() => {
            attach(driving, buffer, CORNERS)
            attach(driving, spots, [['at', 4, 'float', 24, 0, 1], ['way', 2, 'float', 24, 16, 1]])
          }),
        }
      })
      const works = liftWorks(lifts)
      const still: { count: number; shape: WebGLVertexArrayObject }[] = []
      const stand = (shape: ArrayBuffer) => {
        const buffer = store(shape)
        still.push({ count: shape.byteLength / CORNER, shape: arrange(() => attach(standing, buffer, CORNERS)) })
      }
      for (const lot of chalets(scenery, size)) stand(lot)
      stand(works.shape)
      const placeBuffer = store(places)
      const [plainTree, nearTree] = [tree(), boughTree()].map((shape) => {
        const buffer = store(shape)
        return { count: shape.byteLength / CORNER, shape: arrange(() => attach(forest, buffer, CORNERS)) }
      }) as [{ count: number; shape: WebGLVertexArrayObject }, { count: number; shape: WebGLVertexArrayObject }]
      const strand = program(STRAND)
      const strands = lifts.flatMap(({ style, id }, i) => {
        if (!hangs(style)) return []
        const corners = works.cables[i]!.flatMap(({ spots }) => spots.slice(1).flatMap((to, n) => {
          const from = spots[n]!
          // Seen from its other end a line's left is its right, so the sides swap over.
          const [a, b, c, d] = [[...from, ...to, 1], [...from, ...to, -1], [...to, ...from, -1], [...to, ...from, 1]]
          return [...a!, ...b!, ...c!, ...b!, ...d!, ...c!]
        }))
        const buffer = store(new Float32Array(corners).buffer)
        const each = STRAND_CORNER * 4
        return [{ id, count: corners.length / STRAND_CORNER, shape: arrange(() => attach(strand, buffer, [['here', 4, 'float', each, 0, 0], ['there', 4, 'float', each, 16, 0], ['side', 1, 'float', each, 32, 0]])) }]
      })
      const strandAt = { screen: gl.getUniformLocation(strand, 'screen'), wide: gl.getUniformLocation(strand, 'wide'), nearer: gl.getUniformLocation(strand, 'nearer'), tint: gl.getUniformLocation(strand, 'tint') }
      const hung = lifts.flatMap(({ name, style, speed, line }, i) => {
        const cables: Cable[] = works.cables[i]!
        if (cables.length === 0) return []
        const shape = hanging(style)
        const [buffer, spots] = [store(shape), store(null)]
        return [{
          name, style, speed, line, cables, spots, count: shape.byteLength / CORNER,
          /** Seconds it has run for. */
          ran: 0,
          shape: arrange(() => {
            attach(moving, buffer, CORNERS)
            attach(moving, spots, [['at', 4, 'float', 24, 0, 1], ['way', 2, 'float', 24, 16, 1]])
          }),
        }]
      })

      // Funiculars: two cars that pass each other, seen in the open, or as lights over a tunnel.
      const car = funicularCar()
      const trains = lifts.flatMap(({ name, style, speed, line }) => {
        if (style.type !== 'train') return []
        const [buffer, spots] = [store(car), store(null)]
        return [{
          name, speed, rails: track(line), spots, count: car.byteLength / CORNER, underground: style.underground === true,
          ran: 0,
          shape: arrange(() => {
            attach(moving, buffer, CORNERS)
            attach(moving, spots, [['at', 4, 'float', 24, 0, 1], ['way', 2, 'float', 24, 16, 1]])
          }),
        }]
      })
      // A light on the map for each car in a tunnel, glowing, and growing as the map zooms in, as a car would.
      if (trains.some((train) => train.underground) && !map.getSource(LIGHTS)) {
        map.addSource(LIGHTS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
        map.addLayer({ id: `${LIGHTS}-glow`, type: 'circle', source: LIGHTS, paint: { 'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 12, 3, 15, 8, 18, 22], 'circle-color': '#ffd34d', 'circle-opacity': 0.7, 'circle-blur': 1, 'circle-pitch-alignment': 'viewport' } })
        map.addLayer({ id: LIGHTS, type: 'circle', source: LIGHTS, paint: { 'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 12, 1.2, 15, 3, 18, 8], 'circle-color': '#fff3c4', 'circle-stroke-color': '#5b1a8b', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 12, 0.5, 16, 1.5], 'circle-pitch-alignment': 'viewport' } })
      }
      let lit = 0
      const toLngLat = (x: number, y: number) => new MercatorCoordinate(corner.x + x * metre, corner.y + y * metre).toLngLat()

      const uniforms = new globalThis.Map([standing, forest, moving, driving, placed, strand].map((made) => {
        const at = (name: string) => gl.getUniformLocation(made, name)
        return [made, { matrix: at('matrix'), lifted: at('lifted'), fade: at('fade'), area: at('area'), shading: at('shading'), shade: at('shade') }]
      }))
      const forestSize = gl.getUniformLocation(forest, 'size')
      // Used again in every frame: thirty lots of these a second would soon fill a phone's memory with leftovers.
      const out: number[] = []
      const cars: number[][] = vehicles.map(() => [])
      let parcel = new Float32Array(4096)
      const send = (values: number[]) => {
        if (values.length > parcel.length) parcel = new Float32Array(values.length * 2)
        parcel.set(values)
        gl.bufferData(gl.ARRAY_BUFFER, parcel, gl.DYNAMIC_DRAW, 0, values.length)
      }

      // A fresh copy goes to the graphics chip with the trees already cleared.
      unsent = false
      draw = (_, matrix, lifted) => {
        if (unsent) {
          unsent = false
          gl.bindBuffer(gl.ARRAY_BUFFER, placeBuffer)
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, places)
        }
        gl.enable(gl.DEPTH_TEST)
        gl.depthFunc(gl.LEQUAL)
        gl.depthMask(true)
        for (const off of [gl.CULL_FACE, gl.BLEND, gl.STENCIL_TEST]) gl.disable(off)
        const use = (made: WebGLProgram) => {
          const at = uniforms.get(made)!
          gl.useProgram(made)
          gl.uniformMatrix4fv(at.matrix, false, matrix)
          gl.uniform1f(at.lifted, lifted)
          gl.uniform1f(at.fade, fading)
          gl.uniform2f(at.area, size[0], size[1])
          gl.uniform1f(at.shading, shading)
          gl.activeTexture(gl.TEXTURE0)
          gl.bindTexture(gl.TEXTURE_2D, shadeTexture)
          gl.uniform1i(at.shade, 0)
        }
        const part = (row: number, x: number, y: number, z: number) => matrix[row]! * x + matrix[4 + row]! * y + matrix[8 + row]! * z * lifted + matrix[12 + row]!
        const steepness = (row: number) => Math.hypot(matrix[row]!, matrix[4 + row]!, matrix[8 + row]!)
        const [across, down, away] = [steepness(0), steepness(1), steepness(3)]
        const tall = map.getCanvas().clientHeight
        /** Pixels to a metre there, or 0 if nothing within this many metres can be on screen. */
        const scaleAt = (x: number, y: number, z: number, reach: number) => {
          const depth = part(3, x, y, z)
          const w = depth + reach * away
          if (w <= 0 || Math.abs(part(0, x, y, z)) > w + reach * across || Math.abs(part(1, x, y, z)) > w + reach * down) return 0
          return ((down * tall) / 2) / Math.max(1e-9, depth - (reach * away) / 2)
        }

        use(standing)
        for (const { count, shape } of still) {
          gl.bindVertexArray(shape)
          gl.drawArrays(gl.TRIANGLES, 0, count)
        }

        // On the flat map the map's own lines do.
        if (lifted > 0 && strands.length > 0) {
          use(strand)
          const canvas = map.getCanvas()
          gl.uniform2f(strandAt.screen, canvas.clientWidth, canvas.clientHeight)
          const beyond = new Set((map.getGlobalState()['beyond'] as number[] | undefined) ?? [])
          for (const { wide, tint, nearer } of STRAND_LINES) {
            gl.uniform1f(strandAt.wide, wide)
            gl.uniform1f(strandAt.nearer, nearer)
            for (const { id, count, shape } of strands) {
              // Greyed back where it leads only to runs harder than they ski.
              const pale = beyond.has(id) ? 0.7 : 0
              gl.uniform3f(strandAt.tint, tint[0] + (0.9 - tint[0]) * pale, tint[1] + (0.92 - tint[1]) * pale, tint[2] + (0.95 - tint[2]) * pale)
              gl.bindVertexArray(shape)
              gl.drawArrays(gl.TRIANGLES, 0, count)
            }
          }
        }

        if (lettering.length > 0) {
          use(placed)
          for (const { x, y, way, spot, count, shape } of lettering) {
            if (scaleAt(x, y, 0, 5000) === 0) continue
            gl.bindVertexArray(shape)
            gl.bindBuffer(gl.ARRAY_BUFFER, spot)
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([x, y, lifted ? onTheGround(x, y, 0) : 0, 0, ...way]), gl.DYNAMIC_DRAW)
            gl.drawArraysInstanced(gl.TRIANGLES, 0, count, 1)
          }
        }

        use(forest)
        gl.uniform2f(forestSize, size[0], size[1])
        for (const { first, count, middle } of squares) {
          const scale = scaleAt(middle[0], middle[1], middle[2], REACH)
          if (scale === 0) continue
          const pixels = scale * 20
          const share = Math.max(FEWEST, Math.min(1, pixels / ALL_FROM))
          const one = pixels > BOUGHS_FROM ? nearTree : plainTree
          gl.bindVertexArray(one.shape)
          attach(forest, placeBuffer, TREE_PLACES, first)
          gl.drawArraysInstanced(gl.TRIANGLES, 0, one.count, Math.ceil(count * share))
        }

        const now = performance.now()
        const awake = now - touched < REST
        const step = awake ? Math.min(0.2, (now - drawn) / 1000) : 0
        drawn = now
        let seen = false
        use(moving)
        for (const lift of hung) {
          const { name, style, speed, line, cables, spots, count, shape } = lift
          if (!stopped.has(name)) lift.ran += step
          if (!seen && line.some(([x, y, ground]) => scaleAt(x, y, ground, 60) > VISIBLE)) seen = true
          out.length = 0
          // A cable car's two cabins shuttle; everything else goes round and round.
          if (style.type === 'tram') cabinsOn(cables[0]!, shuttle(sideOf(cables[0]!), speed, CABIN_WAIT, lift.ran)[0], out)
          else for (const cable of cables) hangOn(cable, style, lift.ran * speed, out)
          gl.bindVertexArray(shape)
          gl.bindBuffer(gl.ARRAY_BUFFER, spots)
          send(out)
          gl.drawArraysInstanced(gl.TRIANGLES, 0, count, out.length / 6)
        }

        const lights: [number, number][] = []
        for (const train of trains) {
          const { name, speed, rails, spots, count, shape, underground } = train
          if (!stopped.has(name)) train.ran += step
          if (!seen && rails.spots.some(([x, y, ground]) => scaleAt(x, y, ground, 60) > VISIBLE)) seen = true
          out.length = 0
          carsOn(rails, shuttle(rails.along.at(-1)!, speed, FUNICULAR_WAIT, train.ran), out)
          if (underground) {
            for (let i = 0; i < out.length; i += 6) {
              const { lng, lat } = toLngLat(out[i]!, out[i + 1]!)
              lights.push([lng, lat])
            }
            continue
          }
          gl.bindVertexArray(shape)
          gl.bindBuffer(gl.ARRAY_BUFFER, spots)
          send(out)
          gl.drawArraysInstanced(gl.TRIANGLES, 0, count, 2)
        }

        if (lights.length > 0 && now - lit > LIGHTS_EVERY) {
          lit = now
          map.getSource<GeoJSONSource>(LIGHTS)?.setData({ type: 'FeatureCollection', features: lights.map((coordinates) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates } })) })
        }

        driven += step
        use(driving)
        for (const each of cars) each.length = 0
        for (const { loop: road, speed, drivers } of traffic) {
          for (const { start, shape } of drivers) {
            const [x, y, stored, east, south] = placeOn(road, start + driven * speed)
            const z = lifted && scaleAt(x, y, stored, 20) > 0 ? onTheGround(x, y, stored) : stored
            cars[shape]!.push(x, y, z, TYRES_UP, east, south)
            if (!seen && scaleAt(x, y, z, 20) > VISIBLE) seen = true
          }
        }
        vehicles.forEach(({ spots, count, shape }, i) => {
          if (cars[i]!.length === 0) return
          gl.bindVertexArray(shape)
          gl.bindBuffer(gl.ARRAY_BUFFER, spots)
          send(cars[i]!)
          gl.drawArraysInstanced(gl.TRIANGLES, 0, count, cars[i]!.length / 6)
        })
        gl.bindVertexArray(null)
        clearTimeout(next)
        if (seen && awake) next = setTimeout(() => map.triggerRepaint(), FRAME)
      }
      for (const kind of ['touchstart', 'mousedown', 'wheel'] as const) map.getContainer().addEventListener(kind, wake, { capture: true, passive: true })
    },
    onRemove(removed) {
      clearTimeout(next)
      for (const id of [LIGHTS, `${LIGHTS}-glow`]) if (removed.getLayer(id)) removed.removeLayer(id)
      if (removed.getSource(LIGHTS)) removed.removeSource(LIGHTS)
      for (const kind of ['touchstart', 'mousedown', 'wheel'] as const) removed.getContainer().removeEventListener(kind, wake, { capture: true })
    },
    render(gl, { defaultProjectionData }) {
      const leaning = map.getTerrain() !== null
      if (!leaning) onGround = false
      // Until the mountain's shape has come, things would float above it. It may never come, if it was not saved.
      else if (!onGround) {
        if (!map.isSourceLoaded(heights)) return
        onGround = Boolean(map.queryTerrainElevation(map.getCenter()))
      }
      // Worked out in full precision here, as the graphics chip has too little for places on the whole Earth.
      const m = defaultProjectionData.mainMatrix
      for (let i = 0; i < 4; i++) {
        for (let column = 0; column < 12; column += 4) matrix[column + i] = m[column + i]! * metre
        matrix[12 + i] = m[i]! * corner.x + m[4 + i]! * corner.y + m[12 + i]!
      }
      draw(gl as WebGL2RenderingContext, matrix, onGround ? 1 : 0)
    },
  }
  return {
    layer,
    under: 'route-directions',
    inTheAir: lifts.filter(({ style }) => hangs(style)).map(({ id }) => id),
    fade(on) {
      fading = on ? 1 : 0
      map?.triggerRepaint()
    },
    shade(url) {
      shadeUrl = url
      loadShade()
    },
    clear(paths) {
      const next = paths.length > 0 ? treesAlong(trees, pack.terrain, paths, CLEAR) : []
      if (next.length === 0 && cleared.length === 0) return
      for (const i of cleared) places[i * 4 + 3] = heightOf(i)
      for (const i of next) places[i * 4 + 3] = 0
      cleared = next
      unsent = true
      map?.triggerRepaint()
    },
  }
}
