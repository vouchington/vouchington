# TypeScript Standards reference

[Back to TypeScript Standards](typescript-standards.md)

## Third-Party Type Declarations

Use a dependency's bundled declarations when available. If it does not bundle types, prefer its
maintained `@types/*` package in the owning workspace. A repository-owned ambient declaration is a
last-resort boundary: keep it in the nearest shared type root, expose only the members the repository
uses, avoid `any`, and guard its exact type surface with a type-only contract test. Do not add
runtime tests for dependency behavior. Delete ambient declarations when
bundled or maintained types become available.

## Test Mock Linting

Vitest module mocks should use typed dynamic imports, such as
`vi.mock<typeof import('./module.mts')>(import('./module.mts'), () => ({ ... }))`, so mock
factories stay aligned with the module's real export shape.
