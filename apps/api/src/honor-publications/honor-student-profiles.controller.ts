import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { CurrentUser as CurrentUserType } from "../common/current-user";
import { CurrentUser, Roles } from "../common/decorators";
import { UpdateHonorStudentProfileDto } from "./honor-student-profiles.dto";
import { HonorStudentProfilesService } from "./honor-student-profiles.service";
import { UploadedImage } from "../honor-templates/honor-files.service";
import { MAX_BACKGROUND_BYTES } from "../honor-templates/honor-templates.constants";

@Controller("admin/honor-student-profiles")
export class HonorStudentProfilesController {
  constructor(private readonly profiles: HonorStudentProfilesService) {}

  @Roles("SCHOOL_ADMIN")
  @Get(":mssv")
  @Header("Cache-Control", "private, no-store")
  get(@CurrentUser() actor: CurrentUserType, @Param("mssv") mssv: string) {
    return this.profiles.get(actor, mssv);
  }

  @Roles("SCHOOL_ADMIN")
  @Get(":mssv/photo")
  @Header("Cache-Control", "private, no-store")
  async photo(
    @CurrentUser() actor: CurrentUserType,
    @Param("mssv") mssv: string,
  ) {
    const photo = await this.profiles.photo(actor, mssv);
    return new StreamableFile(photo.data, {
      type: photo.mimeType,
      disposition: "inline",
    });
  }

  @Roles("SCHOOL_ADMIN")
  @Patch(":mssv")
  @UseInterceptors(
    FileInterceptor("photo", {
      limits: { fileSize: MAX_BACKGROUND_BYTES, files: 1, fields: 1 },
    }),
  )
  update(
    @CurrentUser() actor: CurrentUserType,
    @Param("mssv") mssv: string,
    @Body() dto: UpdateHonorStudentProfileDto,
    @UploadedFile() file?: UploadedImage,
  ) {
    return this.profiles.update(actor, mssv, dto, file);
  }
}
