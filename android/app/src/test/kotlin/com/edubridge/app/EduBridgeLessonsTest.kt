package com.edubridge.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

internal fun locateRepoDir(name: String): File {
  val candidates = listOf(
    File(name),
    File("../$name"),
    File("../../$name"),
  )
  return candidates.firstOrNull { it.isDirectory }
    ?: error("Could not locate $name directory from ${File(".").absolutePath}")
}

class EduBridgeLessonsTest {
  private val lessons = EduBridgeLessons.fromDirectory(locateRepoDir("lessons"))

  @Test
  fun loadsAllTwentyFourMiddleSchoolLessonsAcrossThreeSubjects() {
    assertEquals(24, lessons.catalog.size)
    val subjects = lessons.catalog.map { it.subject }.toSet()
    assertEquals(setOf("Fen bilimleri", "Matematik", "Türkçe"), subjects)
    assertTrue(lessons.catalog.all { it.exampleQuestion.isNotBlank() && it.sections.isNotEmpty() })
  }

  @Test
  fun solvesFractionComparisonsDeterministicallyWithRelevantHints() {
    val math = requireNotNull(lessons.getLesson())
    val sameDenom = requireNotNull(lessons.answerFractionComparison(math, "3/8 ve 5/8 hangisi daha büyük?"))
    assertEquals("answer", sameDenom.getString("kind"))
    assertTrue(sameDenom.getString("answer").startsWith("5/8 daha büyüktür. 3/8 < 5/8."))
    assertEquals("same-denominator", sameDenom.getJSONObject("source").getString("id"))

    val smaller = requireNotNull(lessons.answerFractionComparison(math, "2/5 ile 2/7 hangisi daha küçük?"))
    assertTrue(smaller.getString("answer").startsWith("2/7 daha küçüktür"))
    assertEquals("same-numerator", smaller.getJSONObject("source").getString("id"))

    val equal = requireNotNull(lessons.answerFractionComparison(math, "2/3 ve 4/6 eşit mi?"))
    assertTrue(equal.getString("answer").startsWith("İki kesir eşittir"))
    assertEquals("equivalent-fractions", equal.getJSONObject("source").getString("id"))
  }

  @Test
  fun rejectsUnsupportedFractionRequestsAndNonFractionQuestions() {
    val math = requireNotNull(lessons.getLesson())
    assertNull(lessons.answerFractionComparison(math, "Gölge neden oluşur?"))
    for (q in listOf("1/0 ile 2/3 hangisi büyük?", "1/2 ile 1/3 topla", "-1/2 ile 2/3 hangisi büyük?")) {
      val res = lessons.answerFractionComparison(math, q)
      assertNotNull(res)
      assertEquals("insufficient", res!!.getString("kind"))
    }
  }

  @Test
  fun findsRelevantAnswerCardsAcrossSubjects() {
    val proportion = requireNotNull(lessons.getLesson("linear-equations"))
    val hits = lessons.findAnswerCards(proportion, "3 kalem 36 TL ise aynı kalemlerden 5 tanesi kaç TL olur?")
    assertTrue(hits.isNotEmpty())
    assertEquals("direct-proportion", hits.first().section.id)

    val slope = requireNotNull(lessons.getLesson("slope-and-ratio"))
    assertTrue(lessons.findAnswerCards(slope, "Peki kitabı perdeye doğru götürürsem?").isEmpty())
  }
}
