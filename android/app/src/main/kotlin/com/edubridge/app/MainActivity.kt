package com.edubridge.app

import android.annotation.SuppressLint
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView

private val Paper = Color(0xFFFBFAF5)
private val Ink = Color(0xFF14302A)
private val Muted = Color(0xFF496057)
private val Forest = Color(0xFF0B604D)
private val Wash = Color(0xFFE8F1E8)

class MainActivity : ComponentActivity() {
  private lateinit var lessons: EduBridgeLessons
  private lateinit var runner: LlamaServerRunner
  private lateinit var httpServer: LocalHttpServer
  private var modelState by mutableStateOf<ModelState>(ModelState.Checking)
  private var bypassModel by mutableStateOf(false)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()

    lessons = EduBridgeLessons(assets)
    runner = LlamaServerRunner(this) { state ->
      runOnUiThread { modelState = state }
    }
    val engine = EduBridgeChatEngine(lessons) { runner.port }
    httpServer = LocalHttpServer(assets, lessons, engine)
    httpServer.start()
    runner.startIfReady()

    setContent {
      Surface(
        modifier = Modifier
          .fillMaxSize()
          .background(Paper)
          .safeDrawingPadding(),
        color = Paper,
      ) {
        val state = modelState
        if (state is ModelState.Ready || bypassModel) {
          EduBridgeWebView(url = "http://127.0.0.1:${httpServer.port}/")
        } else {
          SetupScreen(
            state = state,
            onPickModel = { runner.importModel(it) },
            onRetry = { runner.startIfReady() },
            onContinueOfflineNotes = { bypassModel = true },
          )
        }
      }
    }
  }

  override fun onDestroy() {
    if (isFinishing) {
      httpServer.stop()
      runner.stop()
    }
    super.onDestroy()
  }
}

@Composable
private fun SetupScreen(
  state: ModelState,
  onPickModel: (android.net.Uri) -> Unit,
  onRetry: () -> Unit,
  onContinueOfflineNotes: () -> Unit,
) {
  val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
    if (uri != null) onPickModel(uri)
  }

  Column(
    modifier = Modifier
      .fillMaxSize()
      .background(Paper)
      .padding(24.dp),
    verticalArrangement = Arrangement.Center,
    horizontalAlignment = Alignment.CenterHorizontally,
  ) {
    Surface(
      modifier = Modifier.fillMaxWidth(),
      color = Wash,
      shape = RoundedCornerShape(16.dp),
    ) {
      Column(modifier = Modifier.padding(20.dp)) {
        Text("EduBridge", fontSize = 26.sp, fontWeight = FontWeight.Bold, color = Ink)
        Spacer(modifier = Modifier.height(10.dp))
        when (state) {
          ModelState.Checking, is ModelState.Importing, is ModelState.Loading -> {
            val label = when (state) {
              ModelState.Checking -> "Yerel ders paketleri ve model kontrol ediliyor…"
              is ModelState.Importing -> state.message
              is ModelState.Loading -> "Yerel model hazırlanıyor (${state.modelName})…"
            }
            Text(label, fontSize = 15.sp, color = Muted)
            Spacer(modifier = Modifier.height(16.dp))
            CircularProgressIndicator(color = Forest)
          }
          is ModelState.NeedsModel -> {
            Text(
              "Çevrimdışı yapay zekâ yanıtları için cihazda bir GGUF model dosyası bulunamadı.",
              fontSize = 15.sp,
              color = Ink,
            )
            Spacer(modifier = Modifier.height(8.dp))
            Text(
              "Dosya seçebilir veya USB ile şu klasöre atabilirsin:\n${state.targetDir}",
              fontSize = 13.sp,
              color = Muted,
            )
            Spacer(modifier = Modifier.height(18.dp))
            Button(
              onClick = { picker.launch(arrayOf("*/*")) },
              colors = ButtonDefaults.buttonColors(containerColor = Forest, contentColor = Color.White),
              shape = RoundedCornerShape(10.dp),
            ) {
              Text("Model dosyasını seç (.gguf)")
            }
            Spacer(modifier = Modifier.height(8.dp))
            OutlinedButton(onClick = onContinueOfflineNotes, shape = RoundedCornerShape(10.dp)) {
              Text("Modelsiz ders notlarını aç", color = Forest)
            }
          }
          is ModelState.Error -> {
            Text(state.message, fontSize = 14.sp, color = Color(0xFF9B2C2C))
            Spacer(modifier = Modifier.height(16.dp))
            Button(
              onClick = onRetry,
              colors = ButtonDefaults.buttonColors(containerColor = Forest, contentColor = Color.White),
              shape = RoundedCornerShape(10.dp),
            ) {
              Text("Tekrar dene")
            }
            Spacer(modifier = Modifier.height(8.dp))
            OutlinedButton(onClick = { picker.launch(arrayOf("*/*")) }, shape = RoundedCornerShape(10.dp)) {
              Text("Farklı model seç (.gguf)", color = Forest)
            }
          }
          is ModelState.Ready -> Unit
        }
      }
    }
  }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun EduBridgeWebView(url: String) {
  AndroidView(
    modifier = Modifier.fillMaxSize(),
    factory = { context ->
      WebView(context).apply {
        layoutParams = ViewGroup.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT,
          ViewGroup.LayoutParams.MATCH_PARENT,
        )
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.allowFileAccess = false
        webViewClient = object : WebViewClient() {
          override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
            val target = request?.url ?: return true
            return target.host != "127.0.0.1" && target.host != "localhost"
          }
        }
        loadUrl(url)
      }
    },
  )
}
