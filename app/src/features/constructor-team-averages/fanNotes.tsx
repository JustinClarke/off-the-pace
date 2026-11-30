// Plain-English version of the page badges for the Fan "What am I looking at?" disclosure.
export default function TeamAveragesFanNotes() {
  return (
    <div className="flex flex-col gap-3">
      <p>
        An estimate of the car's part of the lap time for each team, averaged over a season. Faster than the field is
        better. Each race is averaged first, and then every race counts the same.
      </p>
      <p>
        Drivers are not compared head to head. A gap between two teams mostly measures the cars, so each team is shown on
        its own.
      </p>
      <p>A blank means there was no measured reading for that team. It is not zero, and the team gets no place.</p>
    </div>
  )
}
