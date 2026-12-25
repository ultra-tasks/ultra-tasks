package com.superproductivity.superproductivity.widget

import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetUpdateRunnerTest {
    @Test
    fun timeoutFinishesWaitWithoutCancellingOrReorderingWorker() = runBlocking {
        val dispatcher = Executors.newSingleThreadExecutor().asCoroutineDispatcher()
        val scope = CoroutineScope(dispatcher + SupervisorJob())
        val runner = WidgetUpdateRunner(scope)
        val order = mutableListOf<String>()
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        try {
            val first = async(start = CoroutineStart.UNDISPATCHED) {
                runner.runWithin(500, {
                    entered.countDown()
                    check(release.await(5, TimeUnit.SECONDS))
                    order.add("first")
                }) { throw it }
            }
            assertTrue(entered.await(2, TimeUnit.SECONDS))
            assertFalse(first.await())
            val second = async(start = CoroutineStart.UNDISPATCHED) {
                runner.runWithin(5_000, { order.add("second") }) { throw it }
            }
            release.countDown()
            assertTrue(second.await())
            assertEquals(listOf("first", "second"), order)
        } finally {
            release.countDown()
            scope.cancel()
            dispatcher.close()
        }
    }

    @Test
    fun workerReportsFailureAndFinishesWait() = runBlocking {
        val dispatcher = Executors.newSingleThreadExecutor().asCoroutineDispatcher()
        val scope = CoroutineScope(dispatcher + SupervisorJob())
        try {
            val errors = mutableListOf<String?>()
            val runner = WidgetUpdateRunner(scope)
            assertTrue(runner.runWithin(5_000, { error("binder failure") }) {
                errors.add(it.message)
            })
            assertEquals(listOf("binder failure"), errors)
        } finally {
            scope.cancel()
            dispatcher.close()
        }
    }
}
