// Plain-English version of the page badges for the Fan "What am I looking at?" disclosure.
export default function GhostFanNotes() {
  return (
    <div className="flex flex-col gap-3">
      <p>
        How quick each driver looks at one circuit once the car is modelled out. A driver at the top is estimated to be
        the quickest there, whatever their real car let them finish. It is an estimate of the driver's part, not a
        verdict.
      </p>
      <p>
        Real finishing order depends mostly on the car. Taking it out suggests which drivers may have mastered a track
        and which were helped by a quick machine.
      </p>
      <p>
        For each lap the model takes out fuel, tyres, how much grip the track has built up, the weather and the car.
        What is left is averaged per driver and circuit within one rules era (the eras split at the 2022 car change and
        are never mixed). Drivers with few races are pulled toward their own average across that era.
      </p>
    </div>
  )
}
