package com.edubridge.app

import android.content.res.AssetManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale
import kotlin.math.abs

data class AnswerCard(
  val id: String,
  val question: String,
  val terms: List<String>,
  val text: String,
)

data class LessonSection(
  val id: String,
  val title: String,
  val text: String,
  val hints: List<String>,
  val answers: List<AnswerCard>,
)

data class PracticeQuestion(
  val id: String,
  val sourceId: String,
  val prompt: String,
  val options: List<String>,
  val answer: Int,
  val hint: String,
)

data class Lesson(
  val id: String,
  val subject: String,
  val title: String,
  val language: String,
  val exampleQuestion: String,
  val sections: List<LessonSection>,
  val practiceType: String,
  val practiceQuestions: List<PracticeQuestion>,
  val rawJson: String,
)

class EduBridgeLessons private constructor(rawLessonJsonFiles: List<String>) {
  constructor(assets: AssetManager) : this(
    (assets.list("lessons") ?: emptyArray())
      .filter { it.endsWith(".json") }
      .sorted()
      .map { filename -> assets.open("lessons/$filename").bufferedReader(Charsets.UTF_8).use { it.readText() } }
  )

  companion object {
    const val DEFAULT_LESSON_ID = "fraction-comparisons"
    val TR_LOCALE: Locale = Locale.forLanguageTag("tr")
    private val WORD_REGEX = Regex("[\\p{L}\\p{N}]+")
    private val FRACTION_REGEX = Regex("(?<![\\d.,/])([+−-]?\\d+)\\s*/\\s*([+−-]?\\d+)(?![\\d.,/])")
    private val COMPARISON_REGEX = Regex("hangisi|büyük|küçük|karşılaştır|eşit|[<>]")
    private val SMALLER_REGEX = Regex("küçük")
    private val LARGER_REGEX = Regex("büyük")

    fun fromDirectory(dir: File): EduBridgeLessons {
      val files = (dir.listFiles { file -> file.isFile && file.name.endsWith(".json") } ?: emptyArray())
        .sortedBy { it.name }
        .map { it.readText(Charsets.UTF_8) }
      return EduBridgeLessons(files)
    }
  }

  val catalog: List<Lesson>
  val catalogJson: String
  private val lessonsById = LinkedHashMap<String, Lesson>()

  init {
    val loaded = mutableListOf<Lesson>()
    val catalogArr = JSONArray()
    for (raw in rawLessonJsonFiles) {
      val obj = JSONObject(raw)
      val sectionsArr = obj.getJSONArray("sections")
      val sections = (0 until sectionsArr.length()).map { i ->
        val s = sectionsArr.getJSONObject(i)
        val hintsArr = s.optJSONArray("hints") ?: JSONArray()
        val hints = (0 until hintsArr.length()).map { hintsArr.getString(it) }
        val ansArr = s.optJSONArray("answers") ?: JSONArray()
        val answers = (0 until ansArr.length()).map { j ->
          val a = ansArr.getJSONObject(j)
          val termsArr = a.getJSONArray("terms")
          AnswerCard(
            id = a.getString("id"),
            question = a.getString("question"),
            terms = (0 until termsArr.length()).map { termsArr.getString(it) },
            text = a.getString("text"),
          )
        }
        LessonSection(
          id = s.getString("id"),
          title = s.getString("title"),
          text = s.getString("text"),
          hints = hints,
          answers = answers,
        )
      }
      val practice = obj.getJSONObject("practice")
      val practiceType = practice.getString("type")
      val pqArr = practice.optJSONArray("questions") ?: JSONArray()
      val pQuestions = (0 until pqArr.length()).map { i ->
        val q = pqArr.getJSONObject(i)
        val optsArr = q.getJSONArray("options")
        PracticeQuestion(
          id = q.getString("id"),
          sourceId = q.getString("sourceId"),
          prompt = q.getString("prompt"),
          options = (0 until optsArr.length()).map { optsArr.getString(it) },
          answer = q.getInt("answer"),
          hint = q.getString("hint"),
        )
      }
      val lesson = Lesson(
        id = obj.getString("id"),
        subject = obj.getString("subject"),
        title = obj.getString("title"),
        language = obj.getString("language"),
        exampleQuestion = obj.getString("exampleQuestion"),
        sections = sections,
        practiceType = practiceType,
        practiceQuestions = pQuestions,
        rawJson = raw,
      )
      lessonsById[lesson.id] = lesson
      loaded.add(lesson)
      catalogArr.put(JSONObject().apply {
        put("id", lesson.id)
        put("title", lesson.title)
        put("subject", lesson.subject)
        put("language", lesson.language)
        put("exampleQuestion", lesson.exampleQuestion)
      })
    }
    catalog = loaded
    catalogJson = catalogArr.toString()
  }

  fun getLesson(id: String? = DEFAULT_LESSON_ID): Lesson? {
    return lessonsById[id ?: DEFAULT_LESSON_ID]
  }

  private fun words(text: String): List<String> {
    return WORD_REGEX.findAll(text.lowercase(TR_LOCALE)).map { it.value }.toList()
  }

  data class ScoredCard(val answer: AnswerCard, val section: LessonSection, val score: Int)

  fun findAnswerCards(lesson: Lesson, question: String): List<ScoredCard> {
    val qWords = words(question)
    val scored = mutableListOf<ScoredCard>()
    for (section in lesson.sections) {
      for (ans in section.answers) {
        var score = 0
        for (term in ans.terms) {
          val tWords = words(term)
          if (tWords.isEmpty()) continue
          val matched = qWords.indices.any { idx ->
            idx + tWords.size <= qWords.size &&
              tWords.indices.all { off -> qWords[idx + off].startsWith(tWords[off]) }
          }
          if (matched) score += tWords.size * tWords.size
        }
        if (score > 0) scored.add(ScoredCard(ans, section, score))
      }
    }
    return scored.sortedByDescending { it.score }.take(4)
  }

  fun answerFractionComparison(lesson: Lesson, question: String): JSONObject? {
    if (lesson.practiceType != "fraction-comparison") return null
    val matches = FRACTION_REGEX.findAll(question).toList()
    if (matches.isEmpty()) return null
    val lower = question.lowercase(TR_LOCALE)
    if (matches.size != 2 || !COMPARISON_REGEX.containsMatchIn(lower)) {
      return JSONObject().put("kind", "insufficient")
    }
    fun parseNum(s: String): Long? = s.replace('−', '-').toLongOrNull()
    val lNum = parseNum(matches[0].groupValues[1]) ?: return JSONObject().put("kind", "insufficient")
    val lDen = parseNum(matches[0].groupValues[2]) ?: return JSONObject().put("kind", "insufficient")
    val rNum = parseNum(matches[1].groupValues[1]) ?: return JSONObject().put("kind", "insufficient")
    val rDen = parseNum(matches[1].groupValues[2]) ?: return JSONObject().put("kind", "insufficient")
    val okLeft = lNum in 0L..1_000_000L && lDen in 1L..1_000_000L
    val okRight = rNum in 0L..1_000_000L && rDen in 1L..1_000_000L
    if (!okLeft || !okRight) return JSONObject().put("kind", "insufficient")

    val leftCross = lNum * rDen
    val rightCross = rNum * lDen
    val expected = when {
      leftCross < rightCross -> "<"
      leftCross > rightCross -> ">"
      else -> "="
    }
    val lStr = "$lNum/$lDen"
    val rStr = "$rNum/$rDen"
    val (sourceId, hint) = when {
      lDen == rDen -> "same-denominator" to "Paydalar aynı. İki kesrin payını karşılaştır."
      lNum == rNum -> "same-numerator" to "Paylar aynı. Paydası küçük olan kesir daha büyüktür."
      else -> {
        val g = gcd(lDen, rDen)
        val common = (lDen / g) * rDen
        "equivalent-fractions" to "İki kesri $common paydasına genişlet. Ortak paydada payları karşılaştır."
      }
    }
    val wantsSmaller = SMALLER_REGEX.containsMatchIn(lower) && !LARGER_REGEX.containsMatchIn(lower)
    val mainAnswer = when (expected) {
      "=" -> "İki kesir eşittir."
      "<" -> if (wantsSmaller) "$lStr daha küçüktür." else "$rStr daha büyüktür."
      else -> if (wantsSmaller) "$rStr daha küçüktür." else "$lStr daha büyüktür."
    }
    val section = lesson.sections.firstOrNull { it.id == sourceId } ?: lesson.sections.first()
    return JSONObject().apply {
      put("kind", "answer")
      put("answer", "$mainAnswer $lStr $expected $rStr. $hint")
      put("source", JSONObject().apply {
        put("id", section.id)
        put("title", section.title)
        put("lessonId", lesson.id)
        put("subject", lesson.subject)
      })
    }
  }

  private fun gcd(a: Long, b: Long): Long {
    var x = abs(a)
    var y = abs(b)
    while (y != 0L) {
      val t = x % y
      x = y
      y = t
    }
    return if (x == 0L) 1L else x
  }
}
