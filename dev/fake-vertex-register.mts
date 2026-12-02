// Preload shim for `node --import` in local dev servers so Vertex embedding calls
// succeed in-process when no real VERTEX_* project is configured.
import { installFakeVertexIfUnconfigured } from './fake-vertex.mts'

installFakeVertexIfUnconfigured()
