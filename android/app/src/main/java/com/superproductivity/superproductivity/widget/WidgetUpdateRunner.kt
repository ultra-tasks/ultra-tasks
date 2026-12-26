package com.superproductivity.superproductivity.widget

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Wait on a worker independently of its parent scope. When the broadcast
 * budget expires, let the worker complete in order (it may be inside an
 * uninterruptible Binder call), without keeping the broadcast open.
 */
internal class WidgetUpdateRunner(private val workerScope: CoroutineScope) {
    suspend fun runWithin(
        budgetMs: Long,
        update: () -> Unit,
        onFailure: (Exception) -> Unit
    ): Boolean {
        val task = workerScope.async {
            try {
                update()
            } catch (error: Exception) {
                onFailure(error)
            }
        }
        return withTimeoutOrNull(budgetMs) {
            task.await()
            true
        } ?: false
    }
}
