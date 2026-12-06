import type ts from 'typescript'

type CompilerVersion = typeof ts.version

function describeCompilerVersion(version: CompilerVersion): CompilerVersion {
  return version
}

void describeCompilerVersion
