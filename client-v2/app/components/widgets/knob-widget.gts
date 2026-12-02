import Knob from 'client-v2/components/ui/knob';
import { NumberWidget } from 'client-v2/components/widgets/slider-widget';

/** The `knob` widget: a declared number control drawn as a dial. */
export default class KnobWidget extends NumberWidget {
  /** the values its steps hold of their own (none while the sequence it follows is not in the script) */
  get held(): readonly number[] {
    const lane = this.args.control.lane;
    return lane && !lane.missing ? lane.held : [];
  }

  <template>
    <Knob
      @value={{this.value}}
      @mapping={{this.mapping}}
      @label={{@control.label}}
      @effective={{this.effective}}
      @held={{this.held}}
      @onChange={{this.change}}
      @onReset={{this.reset}}
      @onMenu={{this.menu}}
      ...attributes
    />
  </template>
}
