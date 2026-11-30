// Plain-English version of the page badges for the Fan "What am I looking at?" disclosure.
export default function HiddenFanNotes() {
  return (
    <div className="flex flex-col gap-3">
      <p>
        Pick a team car. For every race, the model puts each driver in that car and works out where they would finish,
        then compares that with where they really finished.
      </p>
      <p>
        A driver's own car explains much of that gap, so each one is also measured against what is usual for their team.
        A driver projected 7th who finished 15th may only be showing that the whole team finishes around there.
      </p>
      <p>
        This surfaces drives the results may have buried. Only scenarios with enough data are ranked. The model's
        finishing place has a give-or-take, and the season view favours a driver who falls short again and again over a
        one-off. It is a pointer to rewatch, not a ruling.
      </p>
    </div>
  )
}
