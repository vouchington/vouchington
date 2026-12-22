import onError from '@modules/on-error'
import {
  DYNAMIC_CONFIG_CONFLICT,
  DYNAMIC_CONFIG_SAVED_WITHOUT_HISTORY,
} from '@modules/on-error/error-codes'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  DynamicConfigConflict,
  DynamicConfigHistoryFailure,
  currentUserCanAccessDynamicConfigNamespace,
  dynamicConfigRegistry,
  getDynamicConfigNamespace,
  listDynamicConfigNamespaceHistory,
  listDynamicConfigNamespaces,
  updateDynamicConfigNamespace,
} from '@services/dynamic-config-admin'
import { DynamicConfigValidationError } from 'valkyries/dynamic-config'
import { requireAuth, parseJsonBody, validateRequestContract } from '../../response-helpers.mts'

type UpdateDynamicConfigNamespaceRequest = {
  config: Record<string, unknown>
  expected: Record<string, string | number | boolean>
}

app.route('/api/v1/dynamic-config/namespaces').get(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/dynamic-config/namespaces')
  ctx.json({ namespaces: listDynamicConfigNamespaces(currentUser) })
})

app.route('/api/v1/dynamic-config/namespaces/:namespace/history').get(async (ctx: Context) => {
  const currentUser = await requireAuth(
    ctx,
    'GET:/api/v1/dynamic-config/namespaces/:namespace/history',
  )
  const namespace = ctx.params.namespace!
  const entry = dynamicConfigRegistry.get(namespace)
  ctx.assert(entry, 404, 'Dynamic config namespace not found')
  ctx.assert(
    currentUserCanAccessDynamicConfigNamespace(currentUser, entry, 'view'),
    403,
    'Forbidden',
  )
  validateRequestContract(ctx, 'GET:/api/v1/dynamic-config/namespaces/:namespace/history', {
    path: ctx.params,
  })

  const history = await listDynamicConfigNamespaceHistory(currentUser, namespace)
  ctx.json({ history })
})

app.route('/api/v1/dynamic-config/namespaces/:namespace').get(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/dynamic-config/namespaces/:namespace')
  const namespace = ctx.params.namespace!
  const entry = dynamicConfigRegistry.get(namespace)
  ctx.assert(entry, 404, 'Dynamic config namespace not found')
  ctx.assert(
    currentUserCanAccessDynamicConfigNamespace(currentUser, entry, 'view'),
    403,
    'Forbidden',
  )
  validateRequestContract(ctx, 'GET:/api/v1/dynamic-config/namespaces/:namespace', {
    path: ctx.params,
  })

  const dynamicConfigNamespace = await getDynamicConfigNamespace(currentUser, namespace)
  ctx.json({ namespace: dynamicConfigNamespace })
})

app.route('/api/v1/dynamic-config/namespaces/:namespace').patch(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'PATCH:/api/v1/dynamic-config/namespaces/:namespace')
  const namespace = ctx.params.namespace!
  const entry = dynamicConfigRegistry.get(namespace)
  ctx.assert(entry, 404, 'Dynamic config namespace not found')
  ctx.assert(
    currentUserCanAccessDynamicConfigNamespace(currentUser, entry, 'update'),
    403,
    'Forbidden',
  )

  const body = await parseJsonBody<UpdateDynamicConfigNamespaceRequest>(ctx)
  validateRequestContract(ctx, 'PATCH:/api/v1/dynamic-config/namespaces/:namespace', {
    body,
    path: ctx.params,
  })
  try {
    const result = await updateDynamicConfigNamespace(
      currentUser,
      namespace,
      body.config,
      undefined,
      body.expected,
    )
    ctx.json({ namespace: result!.namespace, changed: result!.changed })
  } catch (err) {
    if (err instanceof DynamicConfigHistoryFailure) {
      onError(err.cause instanceof Error ? err.cause : err)
      // The generic deployed 500 envelope redacts codes. Expose only the known outcome.
      ctx.setStatus(500)
      ctx.json({
        code: DYNAMIC_CONFIG_SAVED_WITHOUT_HISTORY,
        message: err.message,
        request_id: ctx.req.headers['x-request-id'],
      })
      return
    }
    if (err instanceof DynamicConfigConflict) {
      ctx.setStatus(409)
      ctx.json({ code: DYNAMIC_CONFIG_CONFLICT, message: err.message, current: err.current })
      return
    }
    if (err instanceof DynamicConfigValidationError) {
      ctx.throw(400, err.message)
    }
    throw err
  }
})
