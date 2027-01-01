import { T, compile, clamp, sin, cos } from './kit.js'
import { roomOcclusion, movingContact } from './light.js'
import { harbor, farFragment, skyFragment } from './harbor.js'
import { blockVertex, blockFragment, screenVertex, postFragment, glowFragment } from './shaders.js'
const val = (value) => ({ value })
export function engine(canvas, root, actors, letter) {
  const gl = new T.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  })
  gl.autoClear = false
  let shaderFailed = false
  gl.debug.onShaderError = () => {
    shaderFailed = true
  }
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 93),
    seaCam = new T.PerspectiveCamera(38, 1, 0.12, 550)
  const sun = new T.OrthographicCamera(-14.4, 14.4, 11.5, -11.5, 0.1, 80)
  const pos = new T.Vector3(),
    toward = new T.Vector3(),
    up = new T.Vector3(0, 1, 0)
  const sunSize = 2048
  const shadows = new T.WebGLRenderTarget(sunSize, sunSize, {
    depthTexture: new T.DepthTexture(sunSize, sunSize, T.UnsignedIntType),
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
  })
  shadows.depthTexture.minFilter = shadows.depthTexture.magFilter = T.NearestFilter
  const shadowMat = new T.ShaderMaterial({
    vertexShader:
      'void main(){gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}',
    fragmentShader: 'void main(){gl_FragColor=vec4(1.);}',
    colorWrite: false,
  })
  const layers = new T.WebGLRenderTarget(1, 1, {
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
    samples: Math.min(4, gl.capabilities.maxSamples),
  })
  const glowA = new T.WebGLRenderTarget(1, 1, { depthBuffer: false }),
    glowB = glowA.clone()
  const contact = movingContact(actors)
  const U = {
    groundMap: val(roomOcclusion()),
    stance: val(contact.points),
    sunVP: val(new T.Matrix4()),
    shadowTex: val(shadows.depthTexture),
    lightDir: val(new T.Vector3(0.165, 0.498, -1).normalize()),
    eyeDir: val(new T.Vector3()),
    envelope: val(new T.Vector4()),
    camX: val(new T.Vector3()),
    camY: val(new T.Vector3()),
    camPos: val(new T.Vector3()),
    shadowScale: val(1 / sunSize),
    dusk: val(0),
    elapsed: val(0),
    pixel: val(new T.Vector2()),
    worldSize: val(new T.Vector2()),
    clipSpan: val(camera.far - camera.near),
    aoSize: val(0.56),
    aspect: val(1),
    pan: val(0),
    drift: val(0),
    horizon: val(0.884),
    lamps: val(
      [
        [-6.558, 0.536, 3.501],
        [0.23, 2.387, -2.18],
        [-5.768, 2.614, -2.435],
        [5.721, 3.034, -4.035],
        [8.63, 3.25, -0.7],
        [5.51, 2.951, 4.421],
        [0.82, 4.76, -5.02],
        [5.33, 1.56, -3.77],
      ].map((a) => new T.Vector3(...a)),
    ),
  }
  const main = new T.Scene(),
    far = new T.Scene()
  main.add(root)
  const background = harbor(far)
  const mat = (v, f, uniforms) =>
    new T.ShaderMaterial({ vertexShader: v, fragmentShader: f, uniforms: uniforms ?? U })
  const blocks = mat(blockVertex, blockFragment)
  const distance = mat(blockVertex, farFragment)
  compile(root, blocks)
  compile(far, distance)
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), null),
    screen = new T.Camera()
  quad.frustumCulled = false
  const sky = mat(screenVertex, skyFragment)
  const post = mat(screenVertex, postFragment, {
    ...U,
    colorMap: val(layers.texture),
    depthMap: val(layers.depthTexture),
    glowMap: val(glowB.texture),
  })
  const bloom = mat(screenVertex, glowFragment, {
    colorMap: val(layers.texture),
    dir: val(new T.Vector2()),
    extract: val(true),
  })
  for (const pass of [sky, bloom, post]) {
    pass.depthWrite = false
    pass.depthTest = false
  }
  function blit(pass, into) {
    quad.material = pass
    gl.setRenderTarget(into)
    gl.render(quad, screen)
  }
  const camRight = new T.Vector3(),
    camUp = new T.Vector3()
  function resize(w, h, dpr) {
    const W = Math.max(1, Math.floor(w * dpr)),
      H = Math.max(1, Math.floor(h * dpr))
    U.pixel.value.set(1 / W, 1 / H)
    U.aspect.value = W / H
    gl.setSize(W, H, false)
    layers.setSize(W, H)
    glowA.setSize(Math.max(1, Math.floor(W / 4)), Math.max(1, Math.floor(H / 4)))
    glowB.setSize(glowA.width, glowA.height)
    seaCam.aspect = W / H
    seaCam.updateProjectionMatrix()
  }
  function setCamera(rig) {
    const ratio = U.aspect.value,
      { yaw, pitch, cx, cy, cz, zoom } = rig
    const ph = Math.min(28, Math.max(12.64, 23.78 / ratio)) / zoom
    const pw = ph * ratio
    camera.left = -pw * 0.5
    camera.right = pw * 0.5
    camera.top = ph * 0.5
    camera.bottom = -ph * 0.5
    U.worldSize.value.set(pw, ph)
    toward.set(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch))
    U.eyeDir.value.copy(toward)
    camRight.set(cos(yaw), 0, -sin(yaw))
    camUp.crossVectors(toward, camRight).normalize()
    pos.set(cx, cy, cz)
    camera.position.copy(pos).addScaledVector(toward, 39)
    camera.up.copy(up)
    camera.lookAt(pos)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    U.camPos.value.copy(camera.position)
    U.camX.value.copy(camRight)
    U.camY.value.copy(camUp)
    const horizon = clamp(0.891 + (pitch - 0.436) * 0.14 - (cy - 2.23) * 0.014, 0.67, 1.02)
    U.horizon.value = horizon
    const extra = (yaw + 0.414) * 0.36
    U.pan.value = extra + cx * 0.012
    seaCam.position.set(0.42 * cx, 3.26 + (cy - 2.23) * 0.22, 0.56 * cz)
    seaCam.rotation.order = 'YXZ'
    seaCam.rotation.set(-Math.atan((horizon - 0.5) * 0.688655), extra * 0.69, 0)
  }
  function render(rig, t) {
    setCamera(rig)
    U.elapsed.value = t
    U.drift.value = t
    U.dusk.value = rig.dusk
    background(t)
    contact.update()
    if (letter) {
      letter.getWorldPosition(pos)
      U.envelope.value.set(pos.x, pos.y, pos.z, letter.scale.x * letter.parent.scale.x)
    }
    sun.position.copy(U.lightDir.value).multiplyScalar(37)
    sun.position.y += 1.32
    sun.lookAt(0, 1.32, 0)
    sun.updateMatrixWorld()
    U.sunVP.value.multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse)
    gl.setRenderTarget(shadows)
    gl.clear()
    main.overrideMaterial = shadowMat
    gl.render(main, sun)
    main.overrideMaterial = null
    gl.setRenderTarget(layers)
    gl.clear()
    blit(sky, layers)
    gl.render(far, seaCam)
    gl.clearDepth()
    gl.render(main, camera)
    bloom.uniforms.colorMap.value = layers.texture
    bloom.uniforms.extract.value = true
    bloom.uniforms.dir.value.set(0.87 / glowA.width, 0)
    blit(bloom, glowA)
    bloom.uniforms.colorMap.value = glowA.texture
    bloom.uniforms.extract.value = false
    bloom.uniforms.dir.value.set(0, 0.87 / glowA.height)
    blit(bloom, glowB)
    blit(post, null)
    if (shaderFailed) throw new Error('Could not render the office on this GPU')
  }
  function dispose() {
    for (const scene of [main, far]) {
      scene.traverse((node) => {
        if (node.isInstancedMesh) node.dispose()
        node.geometry?.dispose()
      })
      scene.clear()
    }
    for (const resource of [
      blocks,
      distance,
      sky,
      post,
      bloom,
      shadowMat,
      shadows,
      layers,
      glowA,
      glowB,
      quad.geometry,
      U.groundMap.value,
    ]) {
      resource.dispose()
    }
    gl.dispose()
    if (!gl.getContext().isContextLost()) gl.forceContextLoss()
  }
  return { gl, camera, blocks, render, resize, dispose }
}
