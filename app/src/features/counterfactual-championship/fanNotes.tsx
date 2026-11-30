// Plain-English version of the page badges for the Fan "What am I looking at?" disclosure.
export default function ChampionshipFanNotes() {
  return (
    <div className="flex flex-col gap-3">
      <p>
        What if each driver had spent the season in the team car you pick? For example, where would a front-runner have
        finished without their own car's advantage? An estimate, not a verdict.
      </p>
      <p>
        Each driver is tried on their own, so the season totals do not add up to a championship that could have happened,
        and the top total does not show who the strongest driver is.
      </p>
      <p>
        One driver at a time is moved into the chosen car and slotted among everyone else in their real cars, so how
        quick that car is drives the result. Points are the top-ten table (25, 18, 15, 12, 10, 8, 6, 4, 2, 1), given to
        both the model finish and the real finish. Only races where the model had enough data count, and a season with
        fewer than 15 of them is flagged as shaky.
      </p>
    </div>
  )
}
