import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda'
import { resolveRuntimeSecret } from '@lambdas/shared/ssm-secret'
import { SIDELOAD_SIGNING_KEYS_ENV, type PlacementSourcePolicy } from '@ts-shared/url-signing'
import { isOgRequest, isSideloadRequest, parseRouterRequest } from './request/index.mts'
import { fetchImageFromUrl as defaultFetchImageFromUrl } from './http/index.mts'
import { buildErrorResponse } from './response/index.mts'
import {
  HTTP_FETCH_TIMEOUT,
  MAX_INPUT_IMAGE_BYTES,
  type EnvironmentConfig,
  type SideloadConfig,
} from './config.mts'
import { LambdaError } from './errors.mts'
import { resolvePlacementS3Key } from './delivery-registry.mts'
import { normalizeS3Request, normalizeSideloadRequest } from './handler-normalize.mts'
import { handleOgRequest } from './handler-og.mts'
import { authorizeOgDependencies, type OgDependencyAuthorizationResult } from './og/authorize.mts'
import {
  defaultImageRequestDependencies,
  type ImageRequestDependencies,
  processImageRequest,
} from './handler-processing.mts'

const sideloadSigningKeysParameterEnv = 'VOUCHA_SIDELOAD_SIGNING_KEYS_PARAMETER'

export interface LambdaHandlerDependencies extends ImageRequestDependencies {
  fetchImageFromUrl: typeof defaultFetchImageFromUrl
  resolveS3Key: (placement: PlacementSourcePolicy) => Promise<string>
  authorizeDependencies: (
    dependencies: readonly PlacementSourcePolicy[],
  ) => Promise<OgDependencyAuthorizationResult>
}

const defaultLambdaHandlerDependencies: LambdaHandlerDependencies = {
  ...defaultImageRequestDependencies,
  fetchImageFromUrl: defaultFetchImageFromUrl,
  resolveS3Key: resolvePlacementS3Key,
  authorizeDependencies: authorizeOgDependencies,
}

export function createLambdaHandler(
  environments: {
    source: EnvironmentConfig
    sideload: SideloadConfig
  },
  dependencies: Partial<LambdaHandlerDependencies> = {},
) {
  const resolvedDependencies: LambdaHandlerDependencies = {
    ...defaultLambdaHandlerDependencies,
    ...dependencies,
  }

  return async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
    try {
      let sideloadSigningKeys: string | undefined
      if (isSideloadRequest(event) || isOgRequest(event)) {
        sideloadSigningKeys = await resolveRuntimeSecret({
          parameterEnvName: sideloadSigningKeysParameterEnv,
          valueEnvName: SIDELOAD_SIGNING_KEYS_ENV,
        })
      }

      // Parse request using router
      const request = parseRouterRequest(
        event,
        sideloadSigningKeys === undefined ? {} : { sideloadSigningKeys },
      )

      // Branch based on request type
      if (request.type === 'og') {
        return await handleOgRequest(request, environments.source, resolvedDependencies)
      }
      if (request.type === 'sideload') {
        return await handleSideloadRequest(request, environments.sideload, resolvedDependencies)
      }
      return await handleS3Request(request, environments.source, resolvedDependencies)
    } catch (err: unknown) {
      if (err instanceof LambdaError) {
        return buildErrorResponse(err.statusCode, err.message)
      }
      return buildErrorResponse(500, 'Internal server error')
    }
  }
}

async function handleS3Request(
  request: Extract<ReturnType<typeof parseRouterRequest>, { type: 's3' }>,
  config: EnvironmentConfig,
  dependencies: LambdaHandlerDependencies,
): Promise<APIGatewayProxyResult> {
  const originKey = await dependencies.resolveS3Key({
    placementId: request.placementId,
    revision: request.placementRevision,
    imageId: request.key,
  })
  const { cacheKey, format, quality, width } = normalizeS3Request(
    { ...request, key: originKey },
    config,
  )
  const originClient = dependencies.createS3Client(config.s3_bucket_origin)

  return processImageRequest(
    config,
    format,
    width,
    quality,
    cacheKey,
    () => dependencies.fetchImageFromS3(originClient, config.s3_bucket_origin.bucket, originKey),
    dependencies,
  )
}

function handleSideloadRequest(
  request: Extract<ReturnType<typeof parseRouterRequest>, { type: 'sideload' }>,
  config: SideloadConfig,
  dependencies: LambdaHandlerDependencies,
): Promise<APIGatewayProxyResult> {
  const { cacheKey, format, quality, width } = normalizeSideloadRequest(request, config)
  return processImageRequest(
    config,
    format,
    width,
    quality,
    cacheKey,
    () => dependencies.fetchImageFromUrl(request.url, HTTP_FETCH_TIMEOUT, MAX_INPUT_IMAGE_BYTES),
    dependencies,
  )
}
