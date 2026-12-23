import { describe, expect, it, vi } from 'vitest';
import { fitCanvasText, getHonorCanvasSize, renderHonorCanvas, wrapCanvasText } from './canvas-renderer';

const textContext = (measure: (s:string)=>number) => ({ font:'', measureText:(value:string)=>({width:measure(value)}) } as unknown as CanvasRenderingContext2D);

describe('Honor Canvas HD renderer',()=>{
  it('maps the four layouts to high-definition canvas sizes',()=>{
    expect(getHonorCanvasSize('PORTRAIT_4_5')).toEqual({width:2400,height:3000});
    expect(getHonorCanvasSize('SQUARE_1_1')).toEqual({width:3000,height:3000});
    expect(getHonorCanvasSize('LANDSCAPE_16_9')).toEqual({width:3840,height:2160});
    expect(getHonorCanvasSize('A4_PRINT')).toEqual({width:2480,height:3508});
  });

  it('wraps long text at the box width and shrinks text to stay inside the box',()=>{
    const ctx=textContext(s=>s.length*10);
    expect(wrapCanvasText(ctx,'one two three',70)).toEqual(['one two','three']);
    expect(wrapCanvasText(ctx,'name exceptionallylongword',60)).toEqual(['name','except','ionall','ylongw','ord']);
    const fit=fitCanvasText(ctx,'A long student achievement line',{x:0,y:0,w:.12,h:.03,fontSize:8},1000,1000);
    expect(fit.fontSize).toBeLessThan(80);
    expect(fit.lines.length*fit.lineHeight).toBeLessThanOrEqual(30);
  });

  it('draws the chosen student layout on an HD canvas without an external drawing package',async()=>{
    const canvas={width:0,height:0} as HTMLCanvasElement;
    const ctx={canvas,save:vi.fn(),restore:vi.fn(),beginPath:vi.fn(),moveTo:vi.fn(),lineTo:vi.fn(),closePath:vi.fn(),rect:vi.fn(),clip:vi.fn(),fill:vi.fn(),fillRect:vi.fn(),strokeRect:vi.fn(),stroke:vi.fn(),ellipse:vi.fn(),fillText:vi.fn(),measureText:(s:string)=>({width:s.length*10}),drawImage:vi.fn(),set fillStyle(_v:string){},set strokeStyle(_v:string){},set lineWidth(_v:number){},set font(_v:string){},set textAlign(_v:CanvasTextAlign){},set textBaseline(_v:CanvasTextBaseline){}} as unknown as CanvasRenderingContext2D;
    const background={width:2,height:1} as CanvasImageSource;
    await renderHonorCanvas(ctx,{type:'CERTIFICATE',layout:'PORTRAIT_4_5',config:{font:{family:'OpenSans'},colors:{primary:'#153f70',text:'#202020',accent:'#c99a32'},fields:{fullName:{x:.1,y:.3,w:.8,h:.1,fontSize:6,align:'center'},awardTitle:{x:.1,y:.1,w:.8,h:.1,fontSize:5,align:'center'}},signature:{enabled:false}}},[{mssv:'23211TT3834',fullName:'Nguyễn An',className:'23TT1',faculty:'CNTT',awardTitle:'Sinh viên tiêu biểu',achievementContent:'Thành tích'}],{background});
    expect(canvas.width).toBe(2400);expect(canvas.height).toBe(3000);expect(ctx.strokeRect).toHaveBeenCalled();expect(ctx.fillText).toHaveBeenCalled();expect(ctx.drawImage).toHaveBeenCalledWith(background,0.6,0,0.8,1,0,0,2400,3000);
  });
});
