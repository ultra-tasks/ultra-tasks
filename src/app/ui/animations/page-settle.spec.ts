import { BodyClass } from '../../app.constants';
import { settlePage } from './page-settle';

describe('settlePage()', () => {
  let page: HTMLElement;

  beforeEach(() => {
    // CI runners can report `prefers-reduced-motion: reduce`.
    spyOn(window, 'matchMedia').and.returnValue({ matches: false } as MediaQueryList);
    page = document.createElement('div');
    document.body.appendChild(page);
  });

  afterEach(() => {
    page.remove();
    document.body.classList.remove(BodyClass.isDisableAnimations);
  });

  it('fades the page in and leaves no transform behind', async () => {
    settlePage(page);
    const [animation] = page.getAnimations();
    expect(getComputedStyle(page).opacity).toBe('0');
    await animation.finished;
    expect(page.getAnimations().length).toBe(0);
    expect(getComputedStyle(page).transform).toBe('none');
  });

  it('starts over when the page changes again meanwhile', () => {
    settlePage(page);
    settlePage(page);
    expect(page.getAnimations().length).toBe(1);
  });

  it('does nothing with animations off', () => {
    document.body.classList.add(BodyClass.isDisableAnimations);
    settlePage(page);
    expect(page.getAnimations().length).toBe(0);
  });
});
