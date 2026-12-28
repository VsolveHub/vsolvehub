package com.vsolve.jobalerts

import org.json.JSONArray
import org.json.JSONObject

/**
 * The offer card the server sends with an offer's push (`data.card`, `apps.mobile.offer_cards`).
 *
 * The server writes every string (money, dates, distances, counts); this build only lays them out,
 * one layout per [kind] (`OfferCardViews`). A push with no card, a card of another version or a
 * kind this build does not know gets the plain layout from the push's title and body instead, so
 * a server change can never leave a phone with an empty alert.
 */
data class OfferCard(
  val kind: String,
  val chip: String,
  /** The floating card's chip ("RIDE · BIKE"); blank means the same as [chip]. */
  val chipShort: String,
  val amount: String,
  val amountLabel: String,
  val amountNote: String,
  val title: String,
  val vehicle: String,
  val highlightLabel: String,
  val highlight: String,
  val highlightSub: String,
  val routeFrom: String,
  val routeTo: String,
  val lines: List<Line>,
  val rows: List<Row>,
  val tags: List<String>,
  val ready: String,
  /** The floating card's two facts. */
  val compact: List<Row>,
) {
  /** One line of a job's work or a crew's roles: the name, and on the right its count. */
  data class Line(val text: String, val value: String)

  /** One icon row: `icon` is a name in `CardIcons` (`pin`, `cal`, `pickup`, `drop`, ...). */
  data class Row(val icon: String, val text: String, val sub: String)

  /** Rides, parcels, rentals and outstation trips are drawn on navy; home services on cream. */
  val isNavy: Boolean get() = kind in NAVY_KINDS

  /** The floating card's big line: the money, or the job's name when there is no money. */
  val headline: String get() = amount.ifBlank { title }

  companion object {
    const val VERSION = 1
    val KINDS = setOf("visit", "enquiry", "job", "instant", "crew", "ride", "parcel", "rental", "outstation")
    private val NAVY_KINDS = setOf("ride", "parcel", "rental", "outstation")

    fun from(data: JSONObject?): OfferCard? {
      val card = data?.optJSONObject("card") ?: return null
      if (card.optInt("v", 0) != VERSION) return null
      val kind = card.text("kind")
      if (kind !in KINDS) return null
      return OfferCard(
        kind = kind,
        chip = card.text("chip"),
        chipShort = card.text("chip_short"),
        amount = card.text("amount"),
        amountLabel = card.text("amount_label"),
        amountNote = card.text("amount_note"),
        title = card.text("title"),
        vehicle = card.text("vehicle"),
        highlightLabel = card.text("highlight_label"),
        highlight = card.text("highlight"),
        highlightSub = card.text("highlight_sub"),
        routeFrom = card.text("route_from"),
        routeTo = card.text("route_to"),
        lines = card.objects("lines").mapNotNull { line ->
          line.text("text").takeIf { it.isNotBlank() }?.let { Line(it, line.text("value")) }
        },
        rows = rows(card.objects("rows")),
        tags = card.strings("tags"),
        ready = card.text("ready"),
        compact = rows(card.objects("compact")),
      )
    }

    private fun rows(items: List<JSONObject>): List<Row> = items.mapNotNull { row ->
      row.text("text").takeIf { it.isNotBlank() }?.let { Row(row.text("icon"), it, row.text("sub")) }
    }

    /** A string field, or blank: never the word "null" for a JSON null. */
    private fun JSONObject.text(key: String): String =
      if (has(key) && !isNull(key)) optString(key).trim() else ""

    private fun JSONObject.objects(key: String): List<JSONObject> {
      val array: JSONArray = optJSONArray(key) ?: return emptyList()
      return (0 until array.length()).mapNotNull { array.optJSONObject(it) }
    }

    private fun JSONObject.strings(key: String): List<String> {
      val array: JSONArray = optJSONArray(key) ?: return emptyList()
      return (0 until array.length()).mapNotNull { index ->
        if (array.isNull(index)) null else array.optString(index).trim().takeIf { it.isNotBlank() }
      }
    }
  }
}
