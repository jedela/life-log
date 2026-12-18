package io.github.jedela.lifelogsync

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.Period
import java.time.ZoneId
import kotlin.reflect.KClass

/**
 * Reads the last few weeks of sleep, steps and heart rate from Health Connect,
 * then opens Life log with the numbers in the address (#hc=...). Life log saves
 * them on the phone. Nothing leaves the phone.
 */
class MainActivity : ComponentActivity() {
    private val pSleep = HealthPermission.getReadPermission(SleepSessionRecord::class)
    private val pSteps = HealthPermission.getReadPermission(StepsRecord::class)
    private val pHr = HealthPermission.getReadPermission(HeartRateRecord::class)
    private val pRhr = HealthPermission.getReadPermission(RestingHeartRateRecord::class)
    private val perms = setOf(pSleep, pSteps, pHr, pRhr)
    private lateinit var status: TextView
    private var asked = false

    private val ask = registerForActivityResult(
        PermissionController.createRequestPermissionResultContract()
    ) { granted ->
        if (granted.isEmpty()) show("Life log sync needs Health Connect access to read your sleep.\n\nTap here to try again.")
        else sync()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        status = TextView(this).apply {
            textSize = 18f
            setPadding(56, 140, 56, 56)
            setTextColor(0xFF3A0D24.toInt())
            setOnClickListener { asked = false; start() }
        }
        setContentView(status)
        window.decorView.setBackgroundColor(0xFFFFF4F8.toInt())
        start()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        start()
    }

    private fun show(t: String) { status.text = t }

    private fun start() {
        if (HealthConnectClient.getSdkStatus(this) != HealthConnectClient.SDK_AVAILABLE) {
            show("Health Connect isn't available on this phone.")
            return
        }
        val c = HealthConnectClient.getOrCreate(this)
        lifecycleScope.launch {
            val granted = c.permissionController.getGrantedPermissions()
            if (granted.containsAll(perms) || (asked && granted.isNotEmpty())) sync()
            else { asked = true; show("Asking Health Connect…"); ask.launch(perms) }
        }
    }

    private suspend fun <T : Record> readAll(c: HealthConnectClient, type: KClass<T>, f: TimeRangeFilter): List<T> {
        val all = mutableListOf<T>()
        var token: String? = null
        do {
            val r = c.readRecords(ReadRecordsRequest(recordType = type, timeRangeFilter = f, pageToken = token))
            all += r.records
            token = r.pageToken
        } while (!token.isNullOrEmpty())
        return all
    }

    private fun sync() {
        show("Reading your sleep…")
        lifecycleScope.launch {
            try {
                val c = HealthConnectClient.getOrCreate(this@MainActivity)
                val granted = c.permissionController.getGrantedPermissions()
                val zone = ZoneId.systemDefault()
                val days = intent?.data?.getQueryParameter("days")?.toIntOrNull()?.coerceIn(1, 30) ?: 30
                val today = LocalDate.now(zone)
                val first = today.minusDays((days - 1).toLong())
                val from = first.atStartOfDay(zone).toInstant()
                val now = Instant.now()
                val out = sortedMapOf<String, JSONObject>()
                fun day(d: LocalDate) = out.getOrPut(d.toString()) { JSONObject() }

                if (pSleep in granted) {
                    val recs = readAll(c, SleepSessionRecord::class, TimeRangeFilter.between(from.minus(Duration.ofHours(20)), now))
                    for (r in recs) {
                        val d = r.endTime.atZone(zone).toLocalDate()
                        if (d.isBefore(first)) continue
                        var asleep = 0L; var deep = 0L; var rem = 0L; var light = 0L; var awake = 0L
                        if (r.stages.isEmpty()) asleep = Duration.between(r.startTime, r.endTime).seconds
                        for (s in r.stages) {
                            val sec = Duration.between(s.startTime, s.endTime).seconds
                            when (s.stage) {
                                SleepSessionRecord.STAGE_TYPE_DEEP -> { deep += sec; asleep += sec }
                                SleepSessionRecord.STAGE_TYPE_REM -> { rem += sec; asleep += sec }
                                SleepSessionRecord.STAGE_TYPE_LIGHT -> { light += sec; asleep += sec }
                                SleepSessionRecord.STAGE_TYPE_SLEEPING, SleepSessionRecord.STAGE_TYPE_UNKNOWN -> asleep += sec
                                else -> awake += sec
                            }
                        }
                        val o = day(d)
                        if (asleep > o.optLong("sleepS", 0)) { // the main sleep, not a nap
                            o.put("sleepS", asleep).put("deepS", deep).put("remS", rem).put("lightS", light).put("awakeS", awake)
                            o.put("bed", r.startTime.atZone(zone).toLocalTime().toString().take(5))
                            o.put("wake", r.endTime.atZone(zone).toLocalTime().toString().take(5))
                        }
                    }
                }
                val range = TimeRangeFilter.between(first.atStartOfDay(), today.plusDays(1).atStartOfDay())
                if (pSteps in granted) {
                    for (g in c.aggregateGroupByPeriod(AggregateGroupByPeriodRequest(setOf(StepsRecord.COUNT_TOTAL), range, Period.ofDays(1)))) {
                        val n = g.result[StepsRecord.COUNT_TOTAL] ?: continue
                        day(g.startTime.toLocalDate()).put("steps", n)
                    }
                }
                if (pHr in granted) {
                    for (g in c.aggregateGroupByPeriod(AggregateGroupByPeriodRequest(setOf(HeartRateRecord.BPM_AVG), range, Period.ofDays(1)))) {
                        val n = g.result[HeartRateRecord.BPM_AVG] ?: continue
                        day(g.startTime.toLocalDate()).put("hr", n)
                    }
                }
                if (pRhr in granted) {
                    for (r in readAll(c, RestingHeartRateRecord::class, TimeRangeFilter.between(from, now))) {
                        day(r.time.atZone(zone).toLocalDate()).put("rhr", r.beatsPerMinute)
                    }
                }
                val daysObj = JSONObject()
                for ((k, v) in out) daysObj.put(k, v)
                val json = JSONObject().put("v", 1).put("src", "hc").put("days", daysObj).toString()
                val b64 = Base64.encodeToString(json.toByteArray(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
                show("Opening Life log…")
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://jedela.github.io/life-log/#hc=$b64")))
                finish()
            } catch (e: Exception) {
                show("Couldn't read Health Connect: ${e.message}\n\nTap here to try again.")
            }
        }
    }
}
